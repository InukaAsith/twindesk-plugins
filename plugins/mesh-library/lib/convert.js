// Media Library. GPL-3.0, see LICENSE.
// A film its viewer can't play as it is, made into MP4 while it's watched, by ffmpeg on the computer that has it (or that
// downloaded it): the picture only repackaged when it can be, else made again. One run goes from a moment on; jumping
// further starts another. Nothing is written to disk, and ffmpeg waits while nobody takes what it made.
// small: at most 720 lines and about 2 Mbit/s, to keep on a phone.
//   new Convert(ctx) · open(file, {at, audio, can, small}) → {s, start, mime} · read(s) → Buffer | null at the end · close(s)
'use strict';

const { spawn } = require('child_process');
const os = require('os');
const crypto = require('crypto');
const V = require('./video.js');

const MOST = 3; // at once
const IDLE_MS = 90000;
const AHEAD = 3e6; // bytes made and not taken yet
const CHUNK = 180000;

class Convert {
  constructor(ctx) {
    this.ctx = ctx; this.all = new Map();
    ctx.every(15000, () => { for (const [s, x] of this.all) if (Date.now() - x.used > IDLE_MS) this.close(s); });
    ctx.onStop(() => { for (const s of [...this.all.keys()]) this.close(s); });
  }
  async open(file, o) {
    const { ffmpeg, ffprobe } = await V.tools();
    if (!ffmpeg || !ffprobe) throw new Error('This film has to be converted to play, and the computer that has it doesn’t have ffmpeg.');
    const d = await V.details(file);
    if (!d.video) throw new Error('There is no picture in this file.');
    const audio = Math.min(Math.max(0, o.audio | 0), Math.max(0, d.audio.length - 1)), sound = d.audio[audio];
    let at = Math.max(0, Math.min(Number(o.at) || 0, Math.max(0, d.l - 1)));
    const v = d.video, tag = V.picture(v, o.can || {}), copy = !!tag && !o.again && !o.small;
    // A repackaged picture begins at a whole frame: which, is asked first, and said to the viewer.
    if (copy && at) at = parseFloat(String(await V.run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', `${at}%+#1`, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]).catch(() => '0'))) || 0;
    const args = ['-v', 'error', '-nostdin', '-ss', String(copy && at ? at + 0.2 : at), '-i', file, '-map', '0:v:0', ...(sound ? ['-map', `0:a:${audio}`] : []), '-sn', '-dn', '-map_chapters', '-1'];
    if (copy) args.push('-c:v', 'copy', ...(v.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []));
    else args.push('-vf', `${v.woven ? 'yadif=deint=interlaced,' : ''}scale=w='min(${o.small ? 1280 : 1920},iw)':h='min(${o.small ? 720 : 1080},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', ...(o.small ? ['25', '-maxrate', '2M', '-bufsize', '4M'] : ['21', '-maxrate', '5M', '-bufsize', '8M']), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.1', '-g', '50');
    if (sound) args.push('-c:a', ...(copy && sound.codec === 'aac' && sound.ch <= 2 && !at ? ['copy'] : ['aac', '-ac', '2', '-b:a', o.small ? '128k' : '192k']));
    args.push('-max_muxing_queue_size', '4096', '-avoid_negative_ts', 'make_zero', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');
    while (this.all.size >= MOST) this.close([...this.all].sort((a, b) => a[1].used - b[1].used)[0][0]); // the one left alone the longest
    const s = crypto.randomBytes(8).toString('hex'), x = { q: [], n: 0, end: false, bad: '', used: Date.now(), wake: null, p: null };
    x.p = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (o.small) try { os.setPriority(x.p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) { /* as the others */ } // nobody waits for it: the person at this computer comes first
    const ring = () => { const w = x.wake; x.wake = null; if (w) w(); };
    x.p.stdout.on('data', (b) => { x.q.push(b); x.n += b.length; if (x.n > AHEAD) x.p.stdout.pause(); ring(); });
    x.p.stderr.on('data', (b) => { if (x.bad.length < 500) x.bad += b; });
    x.p.on('error', (e) => { x.bad = e.message; x.end = true; ring(); });
    x.p.on('close', () => { x.end = true; ring(); });
    this.all.set(s, x);
    return { s, start: at, mime: `video/mp4; codecs="${[copy ? tag : 'avc1.640029', ...(sound ? ['mp4a.40.2'] : [])].join(',')}"`, copy };
  }
  // The next piece, once there is one.
  // most: bytes. patient: how long to wait for some, ms; then []
  async read(s, most = CHUNK, patient = 0) {
    const x = this.all.get(s);
    if (!x) throw new Error('over');
    x.used = Date.now();
    if (!x.n && !x.end && patient) { await new Promise((r) => { const t = setTimeout(r, patient); x.wake = () => { clearTimeout(t); r(); }; }); if (!this.all.has(s)) throw new Error('over'); if (!x.n && !x.end) return []; }
    while (!x.n && !x.end) await new Promise((r) => { const t = setTimeout(r, 20000); x.wake = () => { clearTimeout(t); r(); }; }).then(() => { if (!this.all.has(s)) throw new Error('over'); });
    x.used = Date.now();
    if (!x.n) { this.all.delete(s); if (!x.any) throw new Error(`This film couldn’t be converted: ${x.bad.split('\n')[0].slice(0, 160) || 'nothing came out'}`); return null; }
    x.any = true;
    let b = x.q.length === 1 ? x.q[0] : Buffer.concat(x.q);
    x.q = []; x.n = 0;
    most = Math.min(CHUNK, Math.max(4096, most | 0));
    if (b.length > most) { x.q = [b.subarray(most)]; x.n = b.length - most; b = b.subarray(0, most); }
    if (x.n < AHEAD / 2) x.p.stdout.resume();
    return b;
  }
  close(s) { const x = this.all.get(s); if (!x) return; this.all.delete(s); x.end = true; if (x.wake) x.wake(); x.p.stdout.destroy(); x.p.kill('SIGKILL'); }
}

module.exports = { Convert };
