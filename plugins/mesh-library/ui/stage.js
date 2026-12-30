// Media Library. GPL-3.0, see LICENSE.
// What plays: the bar at the foot, and the large view that opens from its picture.
'use strict';
(() => {
  const { $, el, svg, I, time, many, art, cover, run, icon, menu, dialog, no, yes } = ML;
  let dragging = false, nowKey = '', row = null, rowKey = '', next = null, stageKey = '';
  const p = () => ML.player(), ctl = (a) => ML.ctl(a);
  ML.posNow = () => { const x = p(); return !x ? 0 : x.playing && !x.wait ? Math.min(x.len || 1e9, x.pos + (Date.now() - ML.at) / 1000) : x.pos || 0; };
  function tick() { const x = p(); if (!x) return; const n = ML.posNow(); if (!dragging) { $('seek').value = x.len ? (n / x.len) * 1000 : 0; $('pos').textContent = time(n); $('seek').setAttribute('aria-valuetext', `${time(n)} of ${time(x.len)}`); } $('seek').style.setProperty('--p', `${$('seek').value / 10}%`); $('vol').style.setProperty('--p', `${$('vol').value}%`); }
  // All that is known about the one that plays, and which one comes after it.
  async function learn() {
    const x = p(), rev = ML.S.summary ? ML.S.summary.rev : 0, k = `${x.dev} ${x.id} ${x.i} ${x.n} ${x.q} ${rev}`; if (k === rowKey) return; rowKey = k;
    const [r, q] = x.id ? await Promise.all([ML.lib('rows', [x.id]).catch(() => []), ML.stageOpen ? TwinDesk.call('queue', { dev: x.dev, at: x.i }).catch(() => null) : null]) : [[], null];
    if (k !== rowKey) return; row = r && r[0] && !r[0].gone ? r[0] : null; if (ML.stageOpen) next = q && q.i === x.i ? q.rows[1] || null : null; bar(); stage();
  }
  const heart = (b, on) => { b.classList.toggle('liked', !!on); b.setAttribute('aria-pressed', String(!!on)); b.title = on ? 'Not a favorite' : 'Add to favorites'; b.setAttribute('aria-label', b.title); };
  function bar() {
    const x = p(); if (!x) return;
    const r = x.row, has = !!x.id;
    $('nowTitle').textContent = r ? r.t : has ? '…' : 'Nothing playing'; $('nowTitle').title = r ? r.t : ''; $('nowWho').textContent = r ? (r.v ? ML.ep(r) || r.a || 'Video' : r.a || '') : has ? '' : 'Choose a song, an album or a playlist';
    const k = r ? `${r.i}${r.c}` : ''; if (k !== nowKey) { nowKey = k; $('art').replaceChildren(art(r && r.c ? r.i : '', r && r.v ? I.film : I.note), svg(I.chev, 'ico up')); }
    $('art').disabled = !has; $('playIcon').setAttribute('d', x.playing ? I.pause : I.play); $('play').setAttribute('aria-label', x.playing ? 'Pause' : 'Play'); $('play').title = `${x.playing ? 'Pause' : 'Play'} (Space)`;
    $('play').classList.toggle('waits', !!(x.playing && x.wait));
    for (const b of ['play', 'prev', 'next', 'seek', 'mix', 'rep']) $(b).disabled = !has;
    $('like').hidden = !row || row.i !== x.id || !!row.v; heart($('like'), row && row.fv);
    $('mix').setAttribute('aria-pressed', String(!!x.mix)); $('mix').title = x.mix ? 'Shuffle is on' : 'Shuffle'; $('rep').setAttribute('aria-pressed', String(!!x.rep && x.rep !== 'off')); $('repOne').hidden = x.rep !== 'one'; $('rep').title = { all: 'Repeating all', one: 'Repeating this song' }[x.rep] || 'Repeat';
    $('len').textContent = time(x.len); if (document.activeElement !== $('vol')) $('vol').value = x.vol === undefined ? 80 : x.vol;
    const quiet = Number($('vol').value) === 0; $('muteIcon').setAttribute('d', quiet ? I.mute : I.vol); $('mute').title = quiet ? 'Sound on' : 'Mute'; $('mute').setAttribute('aria-label', $('mute').title);
    const away = x.dev !== ML.S.me; $('devName').textContent = away ? x.name : 'This computer'; $('devIcon').setAttribute('d', x.phone ? I.phone : I.pc); $('dev').classList.toggle('away', away); $('dev').title = `Play on: ${away ? x.name : 'this computer'}`; $('dev').hidden = ML.S.players.length < 2;
    const left = Math.max(0, x.n - x.i - 1); $('queueN').textContent = left > 999 ? '999+' : left; $('queueN').hidden = !left; $('queueBtn').title = left ? `Queue: ${many(left, 'song')} to come` : 'Queue';
    tick(); learn();
  }

  // ---- the large view ----
  function stage(force) {
    if (!ML.stageOpen) return; const x = p(); if (!x || !x.id) { show(false); return; }
    const r = row && row.i === x.id ? { ...x.row, ...row } : x.row || { t: '…' }, k = JSON.stringify([r, next && next.i, x.dev, x.playing]); if (k === stageKey && !force) return; stageKey = k;
    const s = $('stage'), had = s.contains(document.activeElement) && document.activeElement.dataset.k, id = r.c ? r.i : '';
    let bg = s.querySelector('.bg'); if (!bg || bg.dataset.id !== String(id)) { bg = el('div', { cls: 'bg', 'data-id': String(id) }); if (id) { const i = new Image(); i.alt = ''; i.src = cover(id); bg.append(i); } }
    const like = r.v || !row ? null : icon(I.heart, 'Add to favorites', () => ML.like([r.i], !r.fv), 'heart'); if (like) { heart(like, r.fv); like.dataset.k = 'like'; }
    const facts = [r.y || '', r.g, r.x ? r.x.toUpperCase() : '', r.v && r.h ? `${r.w} × ${r.h}` : ''].filter(Boolean).join(' · ');
    s.replaceChildren(bg, el('div', { cls: 'top' }, el('button', { cls: 'icon-btn', type: 'button', 'aria-label': 'Back to the library', title: 'Back to the library (Esc)', 'data-k': 'close', onclick: () => show(false) }, svg(I.chev)), el('span', { cls: 'small one', text: `${x.playing ? 'Playing on' : 'Paused on'} ${x.dev === ML.S.me ? 'this computer' : x.name}` })),
      el('div', { cls: `mid2${r.v ? ' wide' : ''}` }, art(id, r.v ? I.film : I.note, 'big', r.v ? '' : r.b || r.a || r.t), el('div', { cls: 'words' }, el('h1', { text: r.t }), r.a ? el('button', { cls: 'link who', type: 'button', text: r.a, onclick: () => { show(false); ML.artist(r); } }) : r.sh ? el('div', { cls: 'who', text: ML.ep(r) }) : null,
        r.b && r.al ? el('button', { cls: 'link', type: 'button', text: r.b, onclick: () => { show(false); ML.album(r); } }) : null, facts ? el('div', { cls: 'facts small', text: facts }) : null,
        el('div', { cls: 'acts' }, like, icon(I.plus, 'Add to playlist', () => ML.addTo([r.i]), ''), icon(I.dots, 'More', (e) => ML.songMenu(e.currentTarget, [r.i], [r]), '')))),
      next ? el('button', { cls: 'nextup', type: 'button', onclick: () => ctl({ do: 'next' }), title: 'Play it now' }, art(next.c && next.on ? next.i : '', next.v ? I.film : I.note), el('span', { cls: 'w' }, el('span', { cls: 'small dim', text: 'Next' }), el('span', { cls: 'one', text: `${next.t}${next.a ? ` – ${next.a}` : ''}` }))) : null);
    if (had) { const b = s.querySelector(`[data-k="${had}"]`); if (b) b.focus(); }
  }
  function show(on) { if (on && !(p() && p().id)) return; ML.stageOpen = on; $('stage').hidden = !on; $('app').classList.toggle('staged', on); $('art').title = on ? 'Back to the library' : 'Show what plays large'; $('art').setAttribute('aria-expanded', String(on)); $('art').setAttribute('aria-label', $('art').title); if (on) { rowKey = ''; next = null; stage(true); learn(); $('stage').querySelector('[data-k=close]').focus({ preventScroll: true }); } else $('stage').replaceChildren(); }

  // ---- on which computer ----
  function devices(where) {
    menu(where, [{ head: 'Play on' }, ...ML.S.players.map((x) => ({ t: x.dev === ML.S.me ? `This computer (${x.name})` : x.name, s: x.row && x.id ? `${x.playing ? 'Playing' : 'Paused'}: ${x.row.t}` : 'Nothing playing', on: x.dev === p().dev, icon: x.phone ? I.phone : I.pc, fn: () => to(x.dev) }))]);
  }
  function to(dev) {
    const was = p(); if (was.dev === dev) return; ML.dev = dev === ML.S.me ? '' : dev; const name = ML.nameOf(dev);
    if (was.playing) dialog(`Play on ${dev === ML.S.me ? 'this computer' : name}`, [el('p', { text: `“${was.row ? was.row.t : 'A song'}” is playing on ${was.dev === ML.S.me ? 'this computer' : ML.nameOf(was.dev)}.` })], [no('Leave it there'), yes('Move it', () => TwinDesk.call('move', { from: was.dev, to: dev }))]);
    ML.queueFrom(); bar(); ML.paint(); ML.queue(true); stage();
  }
  $('dev').addEventListener('click', (e) => devices(e.currentTarget));
  $('art').addEventListener('click', () => show(!ML.stageOpen));
  $('like').addEventListener('click', () => { if (row) ML.like([row.i], !row.fv); });
  $('nowWho').addEventListener('click', () => { if (row && row.a && !row.v) { show(false); ML.artist(row); } });
  $('play').addEventListener('click', () => ctl({ do: 'toggle' })); $('next').addEventListener('click', () => ctl({ do: 'next' })); $('prev').addEventListener('click', () => ctl({ do: 'prev' }));
  $('mix').addEventListener('click', () => ctl({ do: 'mix', on: !p().mix })); $('rep').addEventListener('click', () => ctl({ do: 'rep', how: { off: 'all', all: 'one', one: 'off' }[p().rep || 'off'] }));
  $('seek').addEventListener('input', () => { dragging = true; $('pos').textContent = time(($('seek').value / 1000) * (p().len || 0)); tick(); }); $('seek').addEventListener('change', () => { dragging = false; ctl({ do: 'seek', to: ($('seek').value / 1000) * (p().len || 0) }); });
  let soon = null, loud = 80; $('vol').addEventListener('input', () => { tick(); if (!soon) soon = setTimeout(() => { soon = null; ctl({ do: 'vol', to: Number($('vol').value) }); }, 80); });
  $('mute').addEventListener('click', () => { const v = Number($('vol').value); if (v) loud = v; $('vol').value = v ? 0 : loud; tick(); ctl({ do: 'vol', to: Number($('vol').value) }); });
  $('vol').addEventListener('wheel', (e) => { e.preventDefault(); $('vol').value = Number($('vol').value) - Math.sign(e.deltaY) * 4; $('vol').dispatchEvent(new Event('input')); }, { passive: false });
  $('queueBtn').addEventListener('click', () => ML.showQueue($('queue').hidden));
  setInterval(() => { if (!document.hidden && p() && p().playing) tick(); }, 500);
  Object.assign(ML, { bar, stage, showStage: show, stageOpen: false });
  run(Promise.resolve());
})();
