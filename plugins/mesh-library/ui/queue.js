// Media Library. GPL-3.0, see LICENSE.
// The queue: beside the library, which stays as it is. Songs are dropped into it, moved in it, taken out of it.
'use strict';
(() => {
  const { $, el, svg, I, time, long, many, art, run, icon, toast } = ML;
  let key = '', from = -1, pages = 1, got = null, over = -1, lent = false, turn = 0; // from: the first one shown; lent: shown only while something is carried
  const p = () => ML.player();
  const ctl = (a) => ML.ctl(a);

  async function queue(force) {
    const q = $('queue'), now = p(); if (q.hidden || !now || (ML.drag && !force)) return;
    const k = `${now.dev} ${now.q} ${now.i} ${now.n} ${ML.S.summary ? ML.S.summary.rev : 0}`; if (k === key && !force) return;
    const other = key.split(' ')[0] !== now.dev; if (other) { from = -1; pages = 1; } key = k; const mine = ++turn;
    const start = from >= 0 ? Math.min(from, now.i) : Math.max(0, now.i - 1);
    let r = null; for (let n = 0; n < pages; n++) { const x = await run(TwinDesk.call('queue', { dev: now.dev, at: start + n * 100 })); if (!x || mine !== turn) return; r = r ? { ...x, ids: [...r.ids, ...x.ids], rows: [...r.rows, ...x.rows] } : x; if (start + r.ids.length >= x.total) break; }
    got = { ...r, start, dev: now.dev }; draw(other);
  }
  function draw(fresh) {
    const q = $('queue'), r = got, old = q.querySelector('.rows'), top = old ? old.scrollTop : 0, f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.at : undefined, had = q.contains(document.activeElement);
    const all = r.start === 0 && r.ids.length === r.total, end = r.start + r.ids.length === r.total, left = r.rows.slice(Math.max(0, r.i - r.start)).reduce((n, x) => n + (x.l || 0), 0) - Math.max(0, ML.posNow());
    const words = r.total ? [many(r.total, 'song'), end && left > 0 ? `${long(left)} left` : ''].filter(Boolean).join(' · ') : 'Empty';
    const can = !(p() && p().phone);
    const line = (x, k) => {
      const at = r.start + k, now = at === r.i, before = at < r.i;
      const e = el('div', { cls: `q${now ? ' now' : before ? ' was' : ''}`, tabIndex: 0, role: 'listitem', 'data-at': String(at), draggable: can, title: can ? 'Drag to move. Double-click to play' : 'Double-click to play', ondblclick: () => ctl({ do: 'go', to: at }), oncontextmenu: (ev) => { ev.preventDefault(); more(ev, x, at); },
        ondragstart: (ev) => { ev.stopPropagation(); ML.carry(ev, { ids: async () => [x.i], n: 1, title: x.t, from: at, id: x.i, dev: r.dev }); e.classList.add('lifted'); },
        onkeydown: (ev) => { if (ev.target !== e) return; if (ev.key === 'Enter') ctl({ do: 'go', to: at }); else if (ev.key === 'Delete' && !now) take(at, x.i); else if (/^Arrow(Up|Down)$/.test(ev.key)) { ev.preventDefault(); const d = ev.key === 'ArrowUp' ? -1 : 1; if (ev.altKey && can) { if (at + d >= 0 && at + d < r.total) shift(at, x.i, at + d); } else { const n = q.querySelector(`[data-at="${at + d}"]`); if (n) n.focus(); } } else return; ev.stopPropagation(); } },
      el('div', { cls: 'pic' }, art(x.c && x.on ? x.i : '', x.v ? I.film : I.note), now ? el('span', { cls: `eq${p().playing ? '' : ' still'}` }, el('i'), el('i'), el('i')) : el('button', { cls: 'go', type: 'button', tabIndex: -1, 'aria-label': `Play ${x.t}`, title: 'Play', onclick: () => ctl({ do: 'go', to: at }) }, svg(I.play, 'ico fill'))),
      el('div', { cls: 'w' }, el('div', { cls: 'one t', text: x.t }), el('div', { cls: 'one small muted', text: x.a || '' })),
      el('span', { cls: 'len', text: x.l ? time(x.l) : '' }), el('span', { cls: 'acts' }, icon(I.dots, 'More', (ev) => more(ev.currentTarget, x, at)), now ? null : icon(I.x, 'Take out', () => take(at, x.i))));
      return e;
    };
    const lines = r.rows.map(line), i = r.i - r.start;
    const parts = r.total ? [
      r.start > 0 ? el('button', { cls: 'more', type: 'button', text: `${many(r.start, 'song')} before`, onclick: () => { from = Math.max(0, r.start - 100); pages = Math.ceil((r.i - from + 100) / 100); queue(true); } }) : null,
      ...(i >= 0 ? [...lines.slice(0, i), el('h4', { text: p().playing ? 'Now playing' : 'Ready to play' }), lines[i], i + 1 < lines.length ? el('h4', { text: 'Next' }) : null, ...lines.slice(i + 1)] : lines),
      r.start + r.ids.length < r.total ? el('button', { cls: 'more', type: 'button', text: `Show more (${(r.total - r.start - r.ids.length).toLocaleString()})`, onclick: () => { if (from < 0) from = r.start; pages++; queue(true); } }) : el('p', { cls: 'hint', text: can ? 'Drag songs here to add them.' : '' }),
    ] : [el('div', { cls: 'none' }, svg(I.enqueue), el('b', { text: 'Nothing in the queue' }), el('p', { cls: 'muted', text: 'Drag songs, albums or playlists here, or press the queue button beside a song.' }))];
    const list = el('div', { cls: 'rows', role: 'list', 'aria-label': 'Queue' }, ...parts);
    q.replaceChildren(el('header', {}, el('div', { cls: 'w' }, el('h3', { text: 'Queue' }), el('div', { cls: 'small muted one', text: `${words}${r.dev !== ML.S.me ? ` · ${ML.nameOf(r.dev)}` : ''}` })),
      r.total ? icon(I.plus, 'Save as a playlist', async () => { const a = await TwinDesk.call('queueIds', { dev: r.dev }); ML.newList([...new Set(a.ids || a)]); }) : null,
      r.total > 1 ? el('button', { cls: 'btn slim', type: 'button', text: 'Clear', title: 'Take out all but the one that plays', onclick: () => ctl({ do: 'clear' }) }) : null, icon(I.x, 'Close the queue', () => show(false))), list);
    list.scrollTop = fresh ? 0 : top;
    if (had) { const n = f !== undefined && list.querySelector(`[data-at="${f}"]`); if (n) n.focus({ preventScroll: true }); }
  }
  const take = (at, id) => ctl({ do: 'take', at, id });
  async function shift(at, id, to) { if (to === at) return; await ctl({ do: 'shift', at, id, to }); await queue(true); const n = $('queue').querySelector(`[data-at="${to}"]`); if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest' }); } }
  function more(where, x, at) {
    const r = got, now = at === r.i;
    ML.menu(where, [now ? null : ['Play', () => ctl({ do: 'go', to: at })], now || p().phone ? null : ['Play next', () => shift(at, x.i, at < r.i ? r.i : r.i + 1)], ['Add to playlist…', () => ML.addTo([x.i])], x.gone ? null : [x.fv ? 'Not a favorite' : 'Add to favorites', () => ML.like([x.i], !x.fv)], '-', x.al ? ['Go to the album', () => ML.album(x)] : null, x.a ? ['Go to the artist', () => ML.artist(x)] : null, '-', now ? null : ['Take out', () => take(at, x.i), 1]]);
  }

  // ---- dropping: a line shows where it would go ----
  const place = (y) => { // the place in the queue before which it goes
    const l = [...$('queue').querySelectorAll('.q')]; for (const e of l) { const b = e.getBoundingClientRect(); if (y < b.top + b.height / 2) return Number(e.dataset.at); }
    return l.length ? Number(l[l.length - 1].dataset.at) + 1 : 0;
  };
  const line = (at) => { over = at; for (const e of $('queue').querySelectorAll('.q')) { e.classList.toggle('before', Number(e.dataset.at) === at); e.classList.toggle('after', at === Number(e.dataset.at) + 1 && !$('queue').querySelector(`[data-at="${at}"]`)); } };
  const q = $('queue');
  q.addEventListener('dragover', (e) => {
    if (!ML.drag) return; e.preventDefault(); e.dataTransfer.dropEffect = ML.drag.from === undefined ? 'copy' : 'move'; q.classList.add('over');
    let at = place(e.clientY); if (ML.drag.from === undefined && got && got.total) at = Math.max(at, got.i + 1); if (at !== over) line(at); // new ones only after the one that plays
    const l = q.querySelector('.rows'), b = l && l.getBoundingClientRect(); if (b) { if (e.clientY < b.top + 36) l.scrollTop -= 12; else if (e.clientY > b.bottom - 36) l.scrollTop += 12; }
  });
  q.addEventListener('dragleave', (e) => { if (!q.contains(e.relatedTarget)) { line(-1); q.classList.remove('over'); } });
  q.addEventListener('drop', (e) => {
    const d = ML.drag; if (!d) return; e.preventDefault(); const at = place(e.clientY), r = got; line(-1); q.classList.remove('over');
    if (d.from !== undefined) { if (r && r.dev === d.dev) run(shift(d.from, d.id, at > d.from ? at - 1 : at)); return; }
    run((async () => { const ids = await d.ids(); if (ids.length) { await ctl({ do: 'add', ids, at: Math.max(at, r && r.total ? r.i + 1 : 0) }); lent = false; ML.keep('queue', '1'); await queue(true); toast(`${many(ids.length, 'song')} added to the queue.`); } })());
  });
  ML.carrying = (on) => {
    if (on) { if (q.hidden) { lent = true; show(true, true); } return; }
    line(-1); q.classList.remove('over'); for (const e of q.querySelectorAll('.lifted')) e.classList.remove('lifted');
    if (lent) setTimeout(() => { if (lent) { lent = false; show(false, true); } else show(true); }, 60); else queue(true);
    if (ML.late) ML.late();
  };
  function show(on, soft) { q.hidden = !on; q.classList.toggle('lent', !!on && lent); $('app').classList.toggle('queued', on && !lent); $('queueBtn').setAttribute('aria-pressed', String(on)); if (!soft) { lent = false; ML.keep('queue', on ? '1' : '0'); } if (on) { from = -1; pages = 1; queue(true); } ML.sized(); }
  Object.assign(ML, { queue, showQueue: show, queueFrom: () => { from = -1; pages = 1; } });
  // Songs added from anywhere: said, with the way to see them.
  ML.enqueue = async (ids, next) => {
    if (!ids.length) return toast('Nothing that can be added.', true);
    const r = await ctl({ do: 'add', ids, next: !!next }); if (r === undefined) return null;
    const b = $('queueBtn'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
    return toast(`${ids.length > 1 ? many(ids.length, 'song') : 'The song'} ${next ? (ids.length > 1 ? 'play next.' : 'plays next.') : ids.length > 1 ? 'are at the end of the queue.' : 'is at the end of the queue.'}`, false, q.hidden ? ['Show the queue', () => show(true)] : null);
  };
})();
