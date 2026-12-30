// Media Library. GPL-3.0, see LICENSE.
// The hidden window that makes the sound (lib/player.js): one song at a time, and the system's media controls.
'use strict';
(() => {
  const a = document.getElementById('a'), ms = navigator.mediaSession;
  let seq = 0, at = 0, cover = '';
  const say = (e, more) => TwinDesk.send({ e, seq, pos: a.currentTime || 0, len: Number.isFinite(a.duration) ? a.duration : 0, wait: !a.paused && a.readyState < 3, ...more });
  const play = () => { const p = a.play(); if (p) p.catch(() => {}); };
  const named = (r) => { if (ms && r) ms.metadata = new MediaMetadata({ title: r.t || '', artist: r.a || '', album: r.b || '', artwork: cover ? [{ src: cover }] : [] }); };
  let row = null;
  TwinDesk.onMessage((m) => {
    if (m.vol !== undefined) a.volume = m.vol * m.vol; // as loud as it looks
    if (m.load) { seq = m.seq; at = m.pos || 0; if (cover) URL.revokeObjectURL(cover); cover = ''; row = m.row; named(row); a.src = m.load; if (m.play) play(); }
    if (m.row) { row = m.row; named(row); }
    if (m.art && m.seq === seq) { cover = URL.createObjectURL(new Blob([m.art], { type: m.type })); named(row); }
    if (m.play && !m.load) play();
    if (m.pause) a.pause();
    if (m.to !== undefined) { if (a.readyState) a.currentTime = m.to; else at = m.to; }
    if (m.stop) { a.removeAttribute('src'); a.load(); if (ms) { ms.metadata = null; ms.playbackState = 'none'; } }
  });
  a.addEventListener('loadedmetadata', () => { if (at) { a.currentTime = at; at = 0; } });
  for (const e of ['playing', 'pause', 'seeked', 'waiting', 'durationchange']) a.addEventListener(e, () => { if (a.src && !a.ended) say('time'); if (ms) ms.playbackState = a.paused ? 'paused' : 'playing'; });
  setInterval(() => { if (!a.paused) say('time'); }, 5000);
  a.addEventListener('ended', () => say('ended'));
  a.addEventListener('error', () => { if (a.getAttribute('src')) say('error'); });
  if (ms) for (const [k, how] of [['play', 'resume'], ['pause', 'pause'], ['nexttrack', 'next'], ['previoustrack', 'prev']]) ms.setActionHandler(k, () => TwinDesk.send({ key: how }));
  if (ms) ms.setActionHandler('seekto', (d) => TwinDesk.send({ key: 'seek', to: d.seekTime }));
})();
