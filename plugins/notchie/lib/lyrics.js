// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The words of the song that plays, with when each line is sung: from LRCLIB (lrclib.net), an open library. It is told the
// song's title, artist, album and length, nothing else, and only while lyrics are on and they show, in the menu, on the small card or on the closed shape.
'use strict';

const AT = 'https://lrclib.net/api/';
const KEEP = 20, MAX = 200000, WAIT_MS = 8000;

// "[01:02.30]words" → [{at: 62.3, text}]
function lines(text) {
  const out = [];
  for (const row of String(text || '').slice(0, MAX).split('\n')) {
    const times = [...row.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!times.length) continue;
    const words = row.replace(/\[[^\]]*\]|<\d[^>]*>/g, '').trim().slice(0, 200);
    for (const t of times) out.push({ at: Number(t[1]) * 60 + Number(t[2].replace(':', '.')), text: words });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 1000);
}

class Lyrics {
  constructor(get = (...a) => fetch(...a)) { this.get = get; this.kept = new Map(); }

  async _ask(path, q) {
    const u = new URL(path, AT);
    for (const [k, v] of Object.entries(q)) if (v) u.searchParams.set(k, v);
    const once = () => this.get(u.href, { signal: AbortSignal.timeout(WAIT_MS), credentials: 'omit', headers: { 'user-agent': 'TwinDesk Notchie' } });
    const r = await once().catch(once); // it is slow now and then: once more
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`lrclib ${r.status}`);
    const text = await r.text();
    return text.length > 2e6 ? null : JSON.parse(text);
  }

  // [] for none; asked once for a song.
  of(song) {
    const key = [song.title, song.artist].join('\n');
    if (this.kept.has(key)) return this.kept.get(key);
    const p = this._find(song).catch((e) => { this.kept.delete(key); throw e; });
    this.kept.set(key, p);
    if (this.kept.size > KEEP) this.kept.delete(this.kept.keys().next().value);
    return p;
  }
  async _find({ title, artist, album, duration }) {
    if (!title || !artist) return [];
    const secs = duration ? Math.round(duration) : 0;
    const one = await this._ask('get', { track_name: title, artist_name: artist, album_name: album, duration: secs || '' });
    if (one && one.syncedLyrics) return lines(one.syncedLyrics);
    // As others write its title: the same length, give or take, or it's another recording.
    const plain = title.replace(/\s*[([].*?[)\]]|\s+-\s+.*$/g, '').trim() || title;
    const list = await this._ask('search', { track_name: plain, artist_name: artist });
    const hit = (Array.isArray(list) ? list : []).find((x) => x && x.syncedLyrics && (!secs || Math.abs(x.duration - secs) <= 3));
    return hit ? lines(hit.syncedLyrics) : [];
  }
}

module.exports = { Lyrics, lines };
