// Media Library. GPL-3.0, see LICENSE.
// The window a film plays in (lib/player.js tells it what). As the file is, when this player can (td-stream); else as the
// computer that has it converts it, piece by piece into a MediaSource, from the moment that is wanted.
'use strict';
(() => {
  const $ = (id) => document.getElementById(id), v = $('v'), call = (op, a) => TwinDesk.call(op, a);
  const AHEAD = 30, BEHIND = 40; // seconds kept ready, and kept behind
  const type = (c) => MediaSource.isTypeSupported(`video/mp4; codecs="${c}"`);
  const can = { hevc: type('hvc1.1.6.L120.B0'), av1: type('av01.0.08M.08') };
  let seq = 0, id = '', info = null, len = 0, audio = 0, want = false, run = 0, conv = null, cues = [], row = null, tries = 0;
  const time = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
  const say = (e, more) => TwinDesk.send({ e, seq, pos: now(), len, wait: want && v.readyState < 3, ...more });
  const now = () => (moving !== null ? moving : v.currentTime || 0);
  let moving = null; // a jump under way: where to
  const play = () => { const p = v.play(); if (p) p.catch(() => {}); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---- what is shown over it ----
  let hush = null;
  function wake() { document.body.classList.remove('still'); clearTimeout(hush); hush = setTimeout(() => { if (!v.paused && !$('ctl').matches(':focus-within, :hover')) document.body.classList.add('still'); }, 2600); }
  for (const e of ['pointermove', 'pointerdown', 'keydown']) document.addEventListener(e, wake);
  document.addEventListener('pointerleave', () => { if (!v.paused) document.body.classList.add('still'); });
  let told = null;
  function tell(text, button, fn, ms = 6000) { const s = $('say'); s.replaceChildren(text); if (button) { const b = document.createElement('button'); b.type = 'button'; b.textContent = button; b.onclick = () => { s.hidden = true; fn(); }; s.append(b); } s.hidden = false; clearTimeout(told); if (ms) told = setTimeout(() => { s.hidden = true; }, ms); }
  function draw() {
    const t = now(); $('pos').textContent = time(t); $('len').textContent = time(len);
    if (!drag) $('seek').value = len ? (t / len) * 1000 : 0;
    $('seek').style.setProperty('--p', `${$('seek').value / 10}%`); $('vol').style.setProperty('--p', `${$('vol').value}%`);
    $('playIcon').setAttribute('d', want ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5v14l11-7z'); $('play').setAttribute('aria-label', want ? 'Pause' : 'Play');
    $('spin').hidden = !(want && (moving !== null || v.readyState < 3)) || !id;
  }
  function named() {
    const r = row || {}, ep = r.sh ? `${r.sh} · ${r.sn}x${String(r.en).padStart(2, '0')}` : r.a || '';
    $('name').textContent = r.t || ''; $('more').textContent = ep; document.title = [r.t, ep].filter(Boolean).join(' – ') || 'Media Library';
    if (navigator.mediaSession && r.t) navigator.mediaSession.metadata = new MediaMetadata({ title: r.t, artist: ep });
  }

  // ---- getting it ----
  function drop() { // whatever is under way
    run++;
    if (conv) { call('conv', { do: 'close', from: info.from, s: conv.s }).catch(() => {}); conv = null; }
  }
  const failed = (e) => { moving = null; want = false; draw(); const why = String((e && e.message) || e).replace(/^Error: /, ''); tell(why.charAt(0).toUpperCase() + why.slice(1), '', null, 0); say('cannot', { why }); };
  async function load(m) {
    drop(); const mine = run;
    seq = m.seq; id = m.load; row = m.row; want = m.play !== false; len = (row && row.l) || 0; info = null; cues = []; moving = m.pos || 0; tries = 0;
    v.removeAttribute('src'); v.load(); $('cues').textContent = ''; $('say').hidden = true; $('next').hidden = !m.more; $('audL').hidden = $('subL').hidden = true; named(); draw(); wake();
    try {
      let x = await call('film', { id, can });
      if (mine !== run) return;
      audio = x.first;
      const liked = x.aud ? x.audio.findIndex((a) => a.lang === x.aud) : -1;
      if (liked >= 0 && liked !== audio) { x = { ...x, direct: false }; audio = liked; }
      info = x; if (x.l) len = x.l;
      tracks(); start(m.pos || 0);
      if (m.resumed) tell(`From ${time(m.pos)}, where it was left.`, 'Start over', () => jump(0));
    } catch (e) { if (mine === run) failed(e); }
  }
  function start(at) { return info.direct ? asItIs(at) : converted(at); }
  function asItIs(at) {
    moving = at; v.src = `td-stream://mesh-library/song/${id}`;
    const mine = run; v.addEventListener('loadedmetadata', () => { if (mine !== run) return; if (Number.isFinite(v.duration)) len = v.duration; if (at) v.currentTime = Math.min(at, len - 1); else moving = null; if (want) play(); draw(); }, { once: true });
  }
  async function converted(at) {
    drop(); const mine = run; moving = at; draw();
    try {
      const c = await call('conv', { do: 'open', from: info.from, id, at, audio, can, again: tries > 0 });
      if (mine !== run) { call('conv', { do: 'close', from: info.from, s: c.s }).catch(() => {}); return; }
      conv = c;
      if (!MediaSource.isTypeSupported(c.mime)) throw new Error('This player can’t show it.');
      const ms = new MediaSource(), was = v.src; v.src = URL.createObjectURL(ms); if (was.startsWith('blob:')) URL.revokeObjectURL(was);
      await new Promise((r) => ms.addEventListener('sourceopen', r, { once: true }));
      if (mine !== run) return;
      if (len) ms.duration = len;
      const sb = ms.addSourceBuffer(c.mime); sb.timestampOffset = c.start;
      const settled = () => new Promise((r) => { if (sb.updating) sb.addEventListener('updateend', r, { once: true }); else r(); });
      let shown = false, was8 = 0;
      for (;;) {
        const b = await call('conv', { do: 'read', from: info.from, s: c.s });
        if (mine !== run) return;
        if (!b) { await settled(); if (ms.readyState === 'open') ms.endOfStream(); conv = null; break; }
        for (;;) {
          try { sb.appendBuffer(b); break; } catch (e) { if (e.name !== 'QuotaExceededError') throw e; await wait(500); if (mine !== run) return; }
        }
        await settled(); if (mine !== run) return;
        if (v.error) throw new Error(v.error.message || 'This player can’t show it.');
        const r = v.buffered;
        if (!shown && v.readyState && r.length && r.end(r.length - 1) > Math.max(at, r.start(0)) + 0.3) { shown = true; v.currentTime = Math.max(at, r.start(0) + 0.01); if (want) play(); }
        if (v.currentTime > BEHIND + 10 && r.length && r.start(0) < v.currentTime - BEHIND - 10 && !sb.updating) { sb.remove(0, v.currentTime - BEHIND); await settled(); }
        while (mine === run && shown && ahead() > AHEAD) await wait(400);
        if (shown && ahead() > 8) await wait(Math.min(1500, Math.max(0, ahead() - was8) * 600)); // the line is everybody's: a little faster than it's watched
        was8 = ahead();
        if (mine !== run) return;
      }
    } catch (e) {
      if (mine !== run) return;
      conv = null;
      if (/\bover$/.test(e.message)) { lost = true; if (want && ahead() < 2) converted(v.currentTime); return; } // paused for long: it stopped there; goes on when needed
      if (!tries++) return converted(now()); // once more, the picture made again
      failed(e);
    }
  }
  let lost = false;
  // WebKit says it has everything, to Infinity, until it knows what the film is (readyState 0).
  const ahead = () => { if (!v.readyState) return 0; const t = v.currentTime, r = v.buffered; for (let i = 0; i < r.length; i++) if (r.start(i) <= t + 0.3 && r.end(i) > t) return r.end(i) - t; return 0; };
  function jump(t) {
    if (!info) return;
    t = Math.max(0, Math.min(t, Math.max(0, len - 1)));
    if (info.direct) { moving = t; v.currentTime = t; } else {
      const r = v.buffered; let has = false; for (let i = 0; i < r.length; i++) if (r.start(i) <= t && r.end(i) > t + 0.5) has = true;
      if (has && !lost) { moving = t; v.currentTime = t; } else { lost = false; converted(t); }
    }
    draw(); cue(); say('time');
  }
  v.addEventListener('error', () => {
    if (!v.getAttribute('src') || !info || !v.error) return;
    if (info.direct && info.tools) { const t = now(); info.direct = false; tries = 1; converted(t); } else if (info.direct) failed('This film has to be converted to play, and the computer that has it doesn’t have ffmpeg.');
  });

  // ---- its sounds and subtitles ----
  const NAMES = (() => { try { return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }); } catch (_) { return null; } })();
  const lang = (c) => { if (!c) return ''; try { const n = NAMES && NAMES.of(c); return n && n !== c ? n.charAt(0).toUpperCase() + n.slice(1) : c; } catch (_) { return c; } };
  const option = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; return o; };
  function tracks() {
    $('aud').replaceChildren(...info.audio.map((a, n) => option(n, [lang(a.lang), a.title].filter(Boolean).join(' – ') || `Sound ${n + 1}`))); $('aud').value = audio; $('audL').hidden = info.audio.length < 2;
    $('sub').replaceChildren(option('', 'None'), ...info.subs.map((s, n) => option(s.k, [lang(s.lang), s.title].filter(Boolean).join(' – ') || `Subtitles ${n + 1}`))); $('subL').hidden = !info.subs.length;
    const s = info.sub === '-' ? null : info.subs.find((x) => info.sub && (x.lang || x.title) === info.sub) || info.subs.find((x) => x.forced);
    $('sub').value = s ? s.k : ''; if (s) subs(s.k);
  }
  async function subs(k) { const mine = id; cues = []; cue(); if (!k) return; try { const t = await call('sub', { from: info.from, id, k }); if (mine === id && $('sub').value === k) { cues = Cues.parse(t); cue(); if (!cues.length) tell('There is nothing in these subtitles.'); } } catch (e) { tell(`The subtitles couldn’t be read: ${e.message}`); } }
  let shownCue = '';
  function cue() { const t = cues.length ? Cues.at(cues, now()) : ''; if (t !== shownCue) $('cues').textContent = shownCue = t; }
  $('sub').addEventListener('change', () => { const s = info.subs.find((x) => x.k === $('sub').value); subs($('sub').value); call('prefs', { sub: s ? s.lang || s.title : '-' }).catch(() => {}); $('sub').blur(); });
  $('aud').addEventListener('change', () => { const t = now(); audio = Number($('aud').value); const a = info.audio[audio]; call('prefs', { aud: a.lang || '' }).catch(() => {}); if (audio === info.first && info.was) info.direct = true; else if (info.direct) { info.was = true; info.direct = false; } drop(); start(t); $('aud').blur(); });

  // ---- told by the player, and telling it ----
  TwinDesk.onMessage((m) => {
    if (m.vol !== undefined) { v.volume = m.vol * m.vol; if (document.activeElement !== $('vol')) $('vol').value = Math.round(m.vol * 100); }
    if (m.load) load(m);
    if (m.row) { row = m.row; named(); }
    if (m.play && !m.load) { want = true; if (lost || (info && !info.direct && !conv && ahead() < 1 && now() < len - 2)) { lost = false; converted(now()); } else play(); }
    if (m.pause) { want = false; v.pause(); }
    if (m.to !== undefined) jump(m.to);
    draw();
  });
  v.addEventListener('seeked', () => { moving = null; cue(); say('time'); });
  for (const e of ['playing', 'pause', 'waiting', 'durationchange']) v.addEventListener(e, () => { if (e === 'playing') { moving = null; wake(); } if (e === 'waiting' && lost && want) { lost = false; converted(v.currentTime); } if (id && !v.ended) say('time'); if (e === 'pause') document.body.classList.remove('still'); draw(); });
  v.addEventListener('timeupdate', () => { draw(); cue(); });
  v.addEventListener('ended', () => { if (document.fullscreenElement && $('next').hidden) document.exitFullscreen().catch(() => {}); say('ended'); });
  setInterval(() => { if (!v.paused) say('time'); }, 5000);
  const key = (k, to) => TwinDesk.send({ key: k, to });
  let drag = false, soon = null;
  $('play').onclick = () => key('toggle'); $('next').onclick = () => key('next'); $('back').onclick = () => key('seek', now() - 10); $('fwd').onclick = () => key('seek', now() + 10);
  $('seek').addEventListener('input', () => { drag = true; $('pos').textContent = time(($('seek').value / 1000) * len); $('seek').style.setProperty('--p', `${$('seek').value / 10}%`); }); $('seek').addEventListener('change', () => { drag = false; key('seek', ($('seek').value / 1000) * len); $('seek').blur(); });
  $('vol').addEventListener('input', () => { v.volume = ($('vol').value / 100) ** 2; draw(); if (!soon) soon = setTimeout(() => { soon = null; key('vol', Number($('vol').value)); }, 80); });
  const full = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => tell('Full screen isn’t possible here: maximise the window.')); };
  $('full').onclick = full; v.addEventListener('dblclick', full);
  let click = null; v.addEventListener('click', () => { clearTimeout(click); click = setTimeout(() => key('toggle'), 230); }); v.addEventListener('dblclick', () => clearTimeout(click));
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (/^(SELECT)$/.test(e.target.tagName) && /^Arrow/.test(e.key))) return;
    const f = { ' ': () => key('toggle'), k: () => key('toggle'), ArrowLeft: () => key('seek', now() - 10), ArrowRight: () => key('seek', now() + 10), ArrowUp: () => { $('vol').value = Number($('vol').value) + 5; $('vol').dispatchEvent(new Event('input')); }, ArrowDown: () => { $('vol').value = Number($('vol').value) - 5; $('vol').dispatchEvent(new Event('input')); }, f: full, F: full, F11: full, n: () => { if (!$('next').hidden) key('next'); } }[e.key];
    if (f && !(e.key === ' ' && e.target.tagName === 'BUTTON')) { e.preventDefault(); f(); }
  });
  const ms = navigator.mediaSession;
  if (ms) for (const [k, how] of [['play', 'resume'], ['pause', 'pause'], ['nexttrack', 'next'], ['previoustrack', 'prev']]) ms.setActionHandler(k, () => key(how));
  draw();
})();
