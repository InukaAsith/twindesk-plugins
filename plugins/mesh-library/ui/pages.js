// Media Library. GPL-3.0, see LICENSE.
// The first page, and what a search finds: everything alike, by kind, with the best on top.
'use strict';
(() => {
  const { $, el, svg, I, long, time, many, art, mark, run, lib, icon, btn } = ML;
  let turn = 0, homeKey = '', homeHad = null;

  // ---- pictures in a row ----
  // o: {k: album|artist|list|film|show|song}, r: its row
  function card(k, r, q = '') {
    const by = { album: { album: r.k }, artist: { artist: r.k }, list: { list: r.id }, show: { video: 1, show: r.k } }[k], one = k === 'film' || k === 'song', name = one ? r.t : r.name;
    const sub = { album: () => [r.who, r.y || ''].filter(Boolean).join(' · '), artist: () => many(r.n, 'song'), list: () => many(r.n, 'song'), show: () => many(r.n, 'episode'), film: () => (r.at && r.l ? `${time(Math.max(0, r.l - r.at))} left` : r.l ? time(r.l) : ''), song: () => r.a }[k]();
    const ids = async () => (one ? [r.i] : (await lib('ids', { by })).ids), open = () => (one ? play() : ML.inside(k, r)), play = async () => ML.playIds(await ids(), one && r.at ? { pos: r.at } : {});
    const menu = (w) => (one ? ML.songMenu(w, [r.i], [r]) : ML.groupMenu(w, { ...r, id: r.id }, { kind: 'songs', by }, k === 'list'));
    const p = el('div', { cls: 'pic' }, art(one ? (r.c && r.on ? r.i : '') : k === 'list' ? '' : r.c, { artist: I.person, list: I.list, film: I.film, show: I.film, album: I.disc, song: I.note }[k], '', k === 'album' || k === 'artist' ? name : ''), el('button', { cls: 'go', type: 'button', tabIndex: -1, 'aria-label': `Play ${name}`, title: 'Play', onclick: (e) => { e.stopPropagation(); run(play()); } }, svg(I.play, 'ico fill')));
    if (k === 'list' && r.id === 'favorites') p.classList.add('fav'), p.firstChild.replaceChildren(svg(I.heart, 'ico fill'));
    if (k === 'film' && r.at && r.l) { const b = el('i'); b.style.width = `${Math.min(100, (r.at / r.l) * 100)}%`; p.append(el('div', { cls: 'left' }, b)); }
    const e = el('div', { cls: `card2 ${k}`, tabIndex: 0, role: 'button', title: name, draggable: true, onclick: open, onkeydown: (ev) => { if (ev.target === e && ev.key === 'Enter') open(); }, oncontextmenu: (ev) => { ev.preventDefault(); menu(ev); }, ondragstart: (ev) => ML.carry(ev, { ids, n: one ? 1 : r.n, title: name }) },
      p, el('div', { cls: 'one t' }, ...mark(name, q)), el('div', { cls: 'one small muted' }, ...mark(sub, k === 'album' || k === 'song' ? q : '')), icon(I.enqueue, 'Add to the queue', async () => ML.enqueue(await ids()), 'small add'));
    return e;
  }
  function strip(title, cards, all, wrap) {
    if (!cards.length) return null;
    const s = el('div', { cls: wrap ? 'strip wrap' : 'strip' }, ...cards), by = (d) => s.scrollBy({ left: d * Math.max(200, s.clientWidth - 160), behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    return el('section', { cls: 'part' }, el('header', {}, el('h3', { text: title }), all ? el('button', { cls: 'link small', type: 'button', text: all[0], onclick: all[1] }) : null, el('span', { cls: 'w' }), wrap ? null : el('span', { cls: 'nav' }, icon(I.left, 'Back', () => by(-1)), icon(I.right, 'On', () => by(1)))), s);
  }

  // Arrows only where there is more than fits.
  const arrows = () => { for (const s of document.querySelectorAll('.strip')) { const n = s.parentNode.querySelector('.nav'); if (n) n.hidden = s.scrollWidth <= s.clientWidth + 4; } };
  new ResizeObserver(arrows).observe($('page'));

  // ---- the first page ----
  async function homePage(force) {
    const S = ML.S, s = S && S.summary; if (!s || !s.all) return;
    const key = `${s.rev} ${S.recent} ${s.lists.map((l) => `${l.id}${l.n}${l.name}`).join()}`; if (key === homeKey && !force && $('page').childElementCount) return;
    const mine = ++turn, [h, recent] = await Promise.all([run(lib('home')), run(TwinDesk.call('recent'))]); if (mine !== turn || ML.V.kind !== 'home') return;
    if (!h) return; homeKey = key; homeHad = { h, recent };
    const lists = s.lists.slice().sort((a, b) => (b.id === 'favorites') - (a.id === 'favorites') || b.at - a.at);
    const top = $('page').scrollTop, side = [...$('page').querySelectorAll('.strip')].map((x) => x.scrollLeft);
    const seen = new Set(), last = (recent || []).filter((r) => !r.gone && !seen.has(r.i) && seen.add(r.i)).slice(0, 24);
    const quick = (cls, d, t, sub, fn) => el('button', { cls: `quick ${cls}`, type: 'button', onclick: () => run(fn()) }, svg(d, 'ico'), el('span', { cls: 'w' }, el('b', { cls: 'one', text: t }), el('span', { cls: 'one small', text: sub })));
    const fav = s.lists.find((l) => l.id === 'favorites');
    $('page').replaceChildren(...[
      el('div', { cls: 'quicks' },
        s.songs ? quick('mix', I.mix, 'Shuffle everything', many(s.songs, 'song'), () => ML.playQuery({ by: { on: 1 } }, true)) : null,
        fav && fav.n ? quick('fav', I.heart, 'Favorites', many(fav.n, 'song'), async () => ML.inside('list', fav)) : null,
        s.songs ? quick('new', I.down, 'Newest songs', 'The last files added', async () => ML.go({ ...ML.home('songs'), sort: 'added', down: true })) : null,
        s.online.review ? quick('fix', I.gear, 'Song details', `${s.online.review.toLocaleString()} to check`, async () => ML.go(ML.home('manage'))) : null),
      strip('Continue watching', h.watch.map((r) => card('film', r))), strip('Played last', last.map((r) => card(r.v ? 'film' : 'song', r))),
      strip('New in the library', h.fresh.map((r) => card('album', r)), ['All albums', () => ML.go(ML.home('album'))]), strip('From your library today', h.luck.map((r) => card('album', r))), strip('Playlists', lists.map((r) => card('list', r)), ['All playlists', () => ML.go(ML.home('lists'))]),
    ].filter(Boolean));
    $('page').scrollTop = top; [...$('page').querySelectorAll('.strip')].forEach((x, i) => { x.scrollLeft = side[i] || 0; }); arrows();
  }

  // ---- what is found ----
  async function findPage(keep) {
    const q = ML.V.q, mine = ++turn, S = ML.S; if (!S || !S.summary) return;
    const [songs, artists, albums, films, shows] = await run(Promise.all([lib('list', { q, n: 6 }), lib('groups', { kind: 'artist', q, sort: 'most', n: 12 }), lib('groups', { kind: 'album', q, sort: 'most', n: 12 }), S.summary.films ? lib('list', { q, by: { video: 1 }, n: 12 }) : { total: 0, rows: [] }, S.summary.shows ? lib('groups', { kind: 'show', q, n: 6 }) : { total: 0, rows: [] }])) || [];
    if (!songs || mine !== turn || ML.V.kind !== 'find' || ML.V.q !== q) return;
    const low = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), want = low(q).trim(), lists = S.summary.lists.filter((l) => low(l.name).includes(want));
    const n = songs.total + artists.total + albums.total + films.total + shows.total + lists.length;
    ML.found({ songs: songs.total, artist: artists.total, album: albums.total, films: films.total + shows.total, lists: lists.length, all: n });
    if (!n) { $('page').hidden = true; $('empty').hidden = false; $('emptyTitle').textContent = `Nothing found for “${q.trim()}”`; $('emptyText').textContent = 'Try fewer words, or part of one. Accents and capitals don’t matter.'; $('emptyBtn').hidden = true; return; }
    $('page').hidden = false; $('empty').hidden = true;
    // The best: the artist or the album whose name begins so, else the first song.
    const starts = (g) => low(g.name).startsWith(want) || low(g.name).split(/[^\p{L}\p{N}]+/u).join(' ').startsWith(want), who = artists.rows.find(starts), disc = albums.rows.find(starts), exact = songs.rows.find((r) => low(r.t) === want);
    const best = who && (!exact || low(who.name) === want) ? ['artist', who] : exact ? ['song', exact] : disc ? ['album', disc] : songs.rows[0] ? ['song', songs.rows[0]] : null;
    const more = (tab, total, shown) => (total > shown ? [`Show all ${total.toLocaleString()}`, () => ML.scope(tab)] : null), top = keep ? $('page').scrollTop : 0;
    const p = ML.player(), list = el('div', { cls: 'short' }, ...songs.rows.slice(0, 5).map((r, i) => ML.songRow(r, i, { q, playing: p && p.id, short: 1, play: () => ML.playQuery({ q }, false, r.i) })));
    let first = null;
    if (best) { first = card(best[0], best[1], q); first.classList.add('best'); first.insertBefore(el('div', { cls: 'kind small', text: { artist: 'Artist', album: 'Album', song: 'Song' }[best[0]] }), first.children[1]); }
    $('page').replaceChildren(...[
      songs.total ? el('div', { cls: 'duo' }, best ? el('section', { cls: 'part' }, el('header', {}, el('h3', { text: 'Best match' })), first) : null, el('section', { cls: 'part' }, el('header', {}, el('h3', { text: 'Songs' }), songs.total > 5 ? el('button', { cls: 'link small', type: 'button', text: `Show all ${songs.total.toLocaleString()}`, onclick: () => ML.scope('songs') }) : null), list)) : null,
      strip('Artists', (artists.total === 1 && best && best[1] === who ? [] : artists.rows).map((r) => card('artist', r, q)), more('artist', artists.total, 12)), strip('Albums', albums.rows.map((r) => card('album', r, q)), more('album', albums.total, 12)), strip('Playlists', lists.map((r) => card('list', r, q))),
      strip('Series', shows.rows.map((r) => card('show', r, q))), strip('Videos', films.rows.map((r) => card('film', r, q)), more('films', films.total, 12)),
    ].filter(Boolean)); $('page').scrollTop = top; arrows();
  }
  Object.assign(ML, { homePage, findPage, card });
})();
