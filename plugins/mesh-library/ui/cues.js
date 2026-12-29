// Media Library. GPL-3.0, see LICENSE.
// Subtitles as [{from, to, text}] in order, from SubRip or WebVTT; and the ones for a moment.
'use strict';
(function (root) {
  const secs = (s) => { const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/.exec(s); return m ? (Number(m[1]) || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : NaN; };
  // Only words: what a file says in <tags> or {tags} isn't drawn, nor run.
  const plain = (s) => s.replace(/<[^>\n]*>/g, '').replace(/\{\\[^}\n]*\}/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\\N/g, '\n').trim();
  function parse(text) {
    const out = [];
    for (const b of String(text).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
      const l = b.split('\n'), i = l.findIndex((x) => x.includes('-->'));
      if (i < 0) continue;
      const [a, z] = l[i].split('-->'), from = secs(a), to = secs(z), t = plain(l.slice(i + 1).join('\n'));
      if (from >= 0 && to > from && t) out.push({ from, to, text: t });
      if (out.length >= 20000) break;
    }
    return out.sort((p, q) => p.from - q.from);
  }
  function at(cues, t) {
    let a = 0, z = cues.length;
    while (a < z) { const m = (a + z) >> 1; if (cues[m].from <= t) a = m + 1; else z = m; }
    const out = [];
    for (let i = a - 1; i >= 0 && i > a - 12; i--) if (cues[i].to > t) out.unshift(cues[i].text);
    return out.join('\n');
  }
  const api = { parse, at };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Cues = api;
})(this);
