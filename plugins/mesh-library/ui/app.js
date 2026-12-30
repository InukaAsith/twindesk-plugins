// Media Library. GPL-3.0, see LICENSE.
// The library's page: where to look (the side), a list that only draws what is seen, with letters to jump by, and what can be done
// with songs. Everything comes from main.js: TwinDesk.call('lib', {call, args}) and TwinDesk.onState.
'use strict';
(() => {
  const { $, el, svg, I, time, long, size, many, art, mark, toast, run, lib, menu, closeMenu, dialog, no, yes, sure, ask, btn, icon, keep: note } = ML;
  const PAGE = 100, TWINDESK = window.TwinDesk;
  let S = null, V = null; // the state as main.js says it; what is shown
  ML.dev = ''; ML.at = 0; // the computer this page controls ('' this one), and when the state came
  const player = () => (S && (S.players.find((p) => p.dev === (ML.dev || S.me)) || S.players[0])) || null;
  const nameOf = (id) => (S && id === S.me ? 'This computer' : (S && ((S.players.find((p) => p.dev === id) || {}).name || (S.summary && (S.summary.devices.find((d) => d.id === id) || {}).name))) || 'Another computer');
  const ctl = (a) => run(TWINDESK.call('ctl', { ...a, dev: player().dev }));

  // ---- what is shown: {tab, kind, by, q, sort, down, grid, title, who, cover, from: what was shown before a search} ----
  const TABS = [['home', 'Home', I.home], ['songs', 'Songs', I.note], ['album', 'Albums', I.disc], ['artist', 'Artists', I.person], ['genre', 'Genres', I.genre], ['year', 'Years', I.year], ['films', 'Videos', I.film], ['folders', 'Folders', I.dir], ['down', 'Downloads', I.down], ['lists', 'Playlists', I.list], ['manage', 'Manage', I.gear]];
  const gridOf = (tab) => (tab === 'films' ? 'film' : (tab === 'album' || tab === 'artist') && note(`rows.${tab}`) !== '1' ? tab : '');
  const home = (tab) => ({ tab, kind: ['songs', 'films', 'down'].includes(tab) ? 'songs' : tab, by: tab === 'down' ? { dl: 1 } : tab === 'films' ? { video: 1 } : {}, grid: gridOf(tab), title: TABS.find((t) => t[0] === tab)[1], q: '', sort: '', down: false });
  let trail = [], rows = new Map(), total = 0, totalLength = 0, gen = 0, sel = new Set(), cur = -1, anchor = -1; // rows: page → its rows
  const set = (v) => { V = ML.V = v; };
  set(home(note('tab') && TABS.some((t) => t[0] === note('tab')) ? note('tab') : 'home'));
  const isSongs = () => V.kind === 'songs', isGroups = () => ['artist', 'album', 'genre', 'year', 'show'].includes(V.kind), isPage = () => V.kind === 'home' || V.kind === 'find', isList = () => !isPage() && V.kind !== 'manage';
  const inAlbum = () => V.by.album !== undefined;
  const top = () => (isPage() ? $('page') : $('list')).scrollTop;
  function go(v, back) { if (ML.stageOpen) ML.showStage(false); if (back) trail.push({ ...V, scroll: top() }); else { trail = []; if (!v.q) note('tab', v.tab); } set(v); $('search').value = V.q; open(); }
  function open(again) {
    gen++; if (!again) { rows = new Map(); total = 0; totalLength = 0; letters = []; sel.clear(); cur = anchor = -1; $('list').scrollTop = 0; if (!isPage() || V.kind !== was) { $('page').replaceChildren(); $('page').scrollTop = 0; } was = V.kind; }
    closeMenu(); draw(); load(again);
  }
  let was = '';
  function back() { const v = trail.pop(); if (!v) return; const t = trail; set(v); $('search').value = V.q; open(); trail = t; draw(); }
  const query = () => ({ q: V.q, by: V.by, sort: V.sort || undefined, down: V.down || undefined });

  // How the list is laid out: rows, or a grid of pictures. n: how many side by side, h: a line's height
  let G = { n: 1, h: 50 };
  function measure() { if (!V.grid) { G = { n: 1, h: 50 }; return; } const w = $('list').clientWidth - 12, film = V.grid === 'film', n = Math.max(film ? 1 : 2, Math.floor(w / (film ? 196 : 158))); G = { n, h: film ? Math.round((w / n - 24) * 0.5625) + 64 : Math.round(w / n - 24) + 66 }; }

  // ---- fetched as it is seen ----
  async function fetchPage(n) {
    if (isGroups()) return lib('groups', { kind: V.kind, q: V.q, by: V.by, sort: V.sort || undefined, at: n * PAGE, n: PAGE });
    if (isSongs()) return lib('list', { ...query(), at: n * PAGE, n: PAGE });
    if (V.kind === 'folders') {
      const t = await lib('tree', V.dev || '', V.at || ''), q = V.q.toLowerCase();
      const l = t.rows.filter((r) => !q || (r.name || nameOf(r.dev)).toLowerCase().includes(q)), s = V.dev && t.songs ? await lib('list', { by: { in: [V.dev, V.at] }, q: V.q, n: 500 }) : { rows: [], length: 0 };
      return { total: l.length + s.rows.length, rows: [...l, ...s.rows], length: 0, all: true };
    }
    const l = (S.summary ? S.summary.lists : []).filter((x) => !V.q || x.name.toLowerCase().includes(V.q.toLowerCase())).sort((a, b) => (b.id === 'favorites') - (a.id === 'favorites'));
    return { total: l.length, rows: l, all: true };
  }
  async function load(again) {
    if (V.kind === 'manage' || !S || !S.summary) return;
    if (V.kind === 'home') { ML.homePage(!again); return; } if (V.kind === 'find') { ML.findPage(again); return; }
    const g = gen, list = $('list'); measure(); if (V.scroll) { $('space').style.height = `${V.scroll + list.clientHeight * 2}px`; list.scrollTop = V.scroll; }
    const from = Math.floor((Math.floor(list.scrollTop / G.h) * G.n) / PAGE), to = Math.floor((Math.ceil((list.scrollTop + list.clientHeight) / G.h) * G.n) / PAGE);
    const fresh = again ? new Map() : rows; if (again || !letters.length) spell(g);
    for (let n = from; n <= Math.max(from, to); n++) {
      if (fresh.has(n) || (n > 0 && total && n * PAGE >= total && !again)) continue;
      fresh.set(n, null);
      const r = await run(fetchPage(n));
      if (g !== gen) return;
      if (!r) { fresh.delete(n); return; }
      total = r.total; totalLength = r.length || 0;
      if (r.all) { fresh.set(0, r.rows); fresh.all = true; } else fresh.set(n, r.rows);
      if (r.all) break;
    }
    if (g !== gen) return;
    rows = fresh; V.scroll = 0; head(); paint();
  }
  const rowAt = (i) => (rows.all ? (rows.get(0) || [])[i] : (rows.get(Math.floor(i / PAGE)) || [])[i % PAGE]);

  // ---- letters: where each begins, at the list's side, and large while it scrolls ----
  let letters = [], bubbleEnd = null, spelled = '';
  async function spell(g) {
    if (!isSongs() && !isGroups()) { letters = []; rail(); return; }
    const l = await run(lib('letters', isGroups() ? { kind: V.kind, q: V.q, by: V.by, sort: V.sort || undefined } : query())); if (g !== gen) return;
    letters = l && l.length > 1 ? l : []; rail();
  }
  const month = (l) => { const [y, m] = l.split('-'); return m ? new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : l; };
  function rail() {
    const r = $('rail'), h = r.parentNode.clientHeight; r.hidden = letters.length < 2 || total < 30 || !isList(); $('listBox').classList.toggle('railed', !r.hidden); if (r.hidden) return;
    let l = letters; if (l.some((x) => /-/.test(x.l))) { const y = new Set(); l = l.map((x) => ({ l: x.l.slice(0, 4), i: x.i })).filter((x) => !y.has(x.l) && y.add(x.l)); }
    const fit = Math.max(4, Math.floor(h / 15)), step = Math.ceil(l.length / fit); r.shown = step > 1 ? l.filter((_, i) => i % step === 0) : l;
    const k = r.shown.map((x) => x.l).join(); if (k !== spelled || r.childElementCount !== r.shown.length) { spelled = k; r.replaceChildren(...r.shown.map((x) => el('span', { text: /^\d{4}$/.test(x.l) ? `’${x.l.slice(2)}` : x.l, title: x.l }))); }
    here();
  }
  const letterAt = (i) => { let a = 0, b = letters.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (letters[m].i <= i) a = m; else b = m - 1; } return letters[a]; };
  function here() { const r = $('rail'); if (r.hidden || !r.shown) return; const i = Math.floor(($('list').scrollTop + 4) / G.h) * G.n; let on = 0; r.shown.forEach((x, k) => { if (x.i <= i + G.n - 1) on = k; }); [...r.children].forEach((e, k) => e.classList.toggle('on', k === on)); }
  function bubble(hold) {
    const b = $('bubble'); if (!letters.length) return; const i = Math.min(total - 1, Math.floor(($('list').scrollTop + 4) / G.h) * G.n), x = hold || letterAt(Math.min(total - 1, i + G.n - 1)), r = rowAt(Math.max(x.i, i));
    const sub = !r || /\d{4}/.test(x.l) ? '' : r.i ? (V.sort === 'title' || V.by.video ? r.t : V.sort === 'album' ? r.b : r.a) : r.name; b.replaceChildren(el('b', { cls: x.l.length > 2 ? 'long' : '', text: month(x.l) }), ...(sub ? [el('span', { cls: 'one', text: sub })] : []));
    b.classList.add('on'); clearTimeout(bubbleEnd); if (!hold) bubbleEnd = setTimeout(() => b.classList.remove('on'), 650);
  }
  const jump = (i) => { $('list').scrollTop = Math.floor(i / G.n) * G.h; };
  const slide = (e) => { const r = $('rail'), n = r.shown.length, first = r.children[0].getBoundingClientRect().top, last = r.children[n - 1].getBoundingClientRect().bottom, at = Math.max(0, Math.min(n - 1, Math.floor(((e.clientY - first) / (last - first)) * n))), x = r.shown[at] || r.shown[0]; jump(x.i); bubble(x); };
  $('rail').addEventListener('pointerdown', (e) => { e.preventDefault(); $('rail').setPointerCapture(e.pointerId); $('rail').held = true; slide(e); });
  $('rail').addEventListener('pointermove', (e) => { if ($('rail').held) slide(e); });
  for (const x of ['pointerup', 'pointercancel']) $('rail').addEventListener(x, () => { $('rail').held = false; bubble(); });

  // ---- the side ----
  function side() {
    const s = S && S.summary, now = V.found || V.kind === 'find' ? '' : V.tab;
    const tab = ([id, name, d], n) => el('button', { type: 'button', cls: 'tab', 'data-t': id, title: name, 'aria-current': now === id && !(id === 'lists' && V.by.list) ? 'page' : undefined, onclick: () => go(home(id)) }, svg(d), el('span', { cls: 'one', text: name }), n ? el('span', { cls: 'badge', text: n.toLocaleString() }) : null);
    const T = Object.fromEntries(TABS.map((t) => [t[0], t])), lists = s ? s.lists.slice().sort((a, b) => (b.id === 'favorites') - (a.id === 'favorites')) : [];
    const focus = $('side').contains(document.activeElement) && document.activeElement.dataset.t, y = ($('lists') || {}).scrollTop || 0;
    const list = (l) => { const e = el('button', { type: 'button', cls: `tab list${l.id === 'favorites' ? ' fav' : ''}`, 'data-t': `p:${l.id}`, title: `${l.name}: ${many(l.n, 'song')}`, 'aria-current': V.by.list === l.id ? 'page' : undefined, onclick: () => inside('list', l), oncontextmenu: (ev) => { ev.preventDefault(); groupMenu(ev, l, { kind: 'songs', by: { list: l.id } }, true); } }, svg(l.id === 'favorites' ? I.heart : I.list), el('span', { cls: 'one', text: l.name }), el('span', { cls: 'n', text: l.n.toLocaleString() })); return target(e, (ids) => into(l, ids)); };
    $('side').replaceChildren(...['home', 'songs', 'album', 'artist', 'genre', 'year'].map((k) => tab(T[k])), !s || s.films ? tab(T.films) : null, tab(T.folders), tab(T.down, S && S.down.waiting),
      el('div', { cls: 'sideHead' }, el('button', { cls: 'link small', type: 'button', text: 'Playlists', onclick: () => go(home('lists')) }), target(icon(I.plus, 'New playlist', () => newList([])), (ids) => newList(ids))),
      tab([T.lists[0], T.lists[1], T.lists[2]]), el('div', { id: 'lists' }, ...lists.map(list)), tab(T.manage, s && s.online.review));
    $('side').querySelector('[data-t=lists]').classList.add('slim'); $('lists').scrollTop = y;
    if (focus) { const b = $('side').querySelector(`[data-t="${CSS.escape(focus)}"]`); if (b) b.focus({ preventScroll: true }); }
  }
  // Something songs can be dropped on.
  function target(e, fn) {
    e.addEventListener('dragover', (ev) => { if (!ML.drag) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; e.classList.add('over'); });
    e.addEventListener('dragleave', () => e.classList.remove('over'));
    e.addEventListener('drop', (ev) => { const d = ML.drag; if (!d) return; ev.preventDefault(); e.classList.remove('over'); run((async () => fn(await d.ids()))()); });
    return e;
  }
  const into = async (l, ids) => { if (!ids.length) return; if (l.id === 'favorites') { await like(ids, true); return; } const r = await lib('listAdd', l.id, ids); toast(r.added ? `${many(r.added, 'song')} added to “${l.name}”.` : `Already in “${l.name}”.`); };

  // ---- what stands above the list ----
  function draw() {
    side(); const manage = V.kind === 'manage';
    $('panel').hidden = !manage; $('page').hidden = !isPage(); $('listBox').hidden = !isList(); $('back').hidden = !trail.length; $('picked').hidden = true; $('empty').hidden = true;
    $('list').classList.toggle('grid', !!V.grid); head(); if (manage) ML.panel(true); else if (isList()) paint(); else blank();
  }
  function blank() { const none = !S || !S.summary || (!S.summary.all && V.kind === 'home'); $('empty').hidden = !none; if (none) { $('page').hidden = true; says(); } else if (V.kind === 'home') $('page').hidden = false; }
  let headKey = '';
  function head() {
    const s = S && S.summary, words = [], deep = trail.length > 0 && V.kind === 'songs' && !V.found;
    $('search').placeholder = V.tab === 'films' ? 'Search videos and series' : V.kind === 'folders' ? 'Search in this folder' : deep ? `Search in “${V.title}”` : 'Search songs, artists, albums and playlists';
    if (V.kind === 'manage') words.push('Folders, computers and song details');
    else if (isSongs()) { words.push(V.by.video ? many(total, 'video') : many(total, V.tab === 'down' || V.by.list ? 'item' : 'song')); if (totalLength) words.push(long(totalLength)); } else if (isList() && (V.kind !== 'folders' || !V.dev)) words.push(many(total, { artist: 'artist', album: 'album', genre: 'genre', year: 'year', show: 'series', folders: 'computer', lists: 'playlist' }[V.kind], V.kind === 'show' ? 'series' : undefined));
    if (V.y) words.unshift(String(V.y));
    if (V.tab === 'down' && S) { const d = S.down; words.push(size(d.bytes)); if (d.waiting) words.push(`${d.waiting} on the way`); }
    if ((V.tab === 'songs' || V.kind === 'home') && s && s.scan) words.push(s.scan.total ? `reading ${s.scan.done.toLocaleString()} of ${s.scan.total.toLocaleString()}` : 'looking for files');
    const hero = V.hero || '', first = hero === 'list' && rows.get(0) ? [...new Map(rows.get(0).filter((r) => r.c && r.on).map((r) => [r.al || r.i, r.i])).values()].slice(0, 4) : [];
    const key = JSON.stringify([V, trail.length, words, total > 0, first, s && [s.watching, s.shows, s.films, s.folders.length], S && S.me, found]); if (key === headKey) return; headKey = key;
    $('head').hidden = V.kind === 'find' || (V.kind === 'home' && !(s && s.scan)); $('head').classList.toggle('hero', !!hero);
    const pic = !hero ? [] : hero === 'list' ? [el('div', { cls: `art mosaic${first.length > 3 ? ' four' : ''}${V.by.list === 'favorites' ? ' fav' : ''}` }, ...(first.length ? (first.length > 3 ? first : first.slice(0, 1)).map((i) => { const x = new Image(); x.alt = ''; x.src = ML.cover(i); return x; }) : [svg(V.by.list === 'favorites' ? I.heart : I.list)]))] : [art(V.cover, { artist: I.person, album: I.disc, genre: I.genre, year: I.year, show: I.film }[hero], hero === 'artist' ? 'round' : '', hero === 'artist' || hero === 'album' ? V.title : '')];
    $('pic').replaceChildren(...pic); $('pic').hidden = !hero;
    $('kind').textContent = { artist: 'Artist', album: 'Album', genre: 'Genre', year: 'Year', list: 'Playlist', show: 'Series' }[hero] || ''; $('title').textContent = V.title;
    $('sub').replaceChildren(...(V.who ? [el('button', { cls: 'link', type: 'button', text: V.who, onclick: () => artist({ a: V.who, A: V.who }) }), ' · '] : []), words.join(' · '));
    const acts = [], can = total > 0, all = (isSongs() && (!V.by.video || V.by.show !== undefined)) || (V.kind === 'folders' && V.dev);
    if (V.kind !== 'find') chips(acts, s);
    if (all && can) acts.push(btn('Play', () => playAll(false), 'primary', I.play), btn('Shuffle', () => playAll(true), '', I.mix), icon(I.enqueue, 'Add all to the queue', async () => ML.enqueue((await lib('ids', folderQuery())).ids), ''));
    if ((isSongs() && !V.by.watch && can) || (isGroups() && ['album', 'artist'].includes(V.kind) && can)) {
      const o = isGroups() ? [['', 'A to Z'], ...(V.kind === 'album' ? [['year', 'Newest first']] : []), ['most', 'Most songs']] : V.by.video ? [['', V.q ? 'Best match' : V.by.show !== undefined ? 'Episodes' : 'Title'], ['year', 'Year'], ['added', 'Newest file'], ['length', 'Longest']] : [['', V.by.list ? 'Its own order' : V.q ? 'Best match' : inAlbum() ? 'Track' : 'Artist and album'], ['title', 'Title'], ...(V.by.list || V.q ? [['artist', 'Artist']] : []), ['album', 'Album'], ['year', 'Year'], ['added', 'Newest file'], ['length', 'Length']];
      const x = el('select', { 'aria-label': 'Sort by', title: 'Sort by', onchange: (e) => sortBy(e.target.value, ['added', 'length', 'year'].includes(e.target.value)) }, ...o.map(([v, t]) => el('option', { value: v, text: t }))); x.value = V.sort || ''; acts.push(x);
    }
    if (['album', 'artist'].includes(V.kind) && can) acts.push(icon(V.grid ? I.list : I.genre, V.grid ? 'Show as a list' : 'Show as pictures', () => { note(`rows.${V.kind}`, V.grid ? '1' : '0'); V.grid = V.grid ? '' : V.kind; open(); }, ''));
    if (isSongs() && can) acts.push(icon(I.dots, 'More', (e) => wholeMenu(e.currentTarget), ''));
    if (V.kind === 'folders' && (!V.dev || V.dev === (S && S.me)) && !V.at) acts.push(btn('Add a folder…', () => ML.addFolder(), V.dev ? '' : 'primary'), btn('Manage folders', () => go(home('manage'))));
    if (V.kind === 'lists') acts.push(btn('New playlist', () => newList([]), 'primary', I.plus));
    $('acts').replaceChildren(...acts); looking();
  }
  const group = (label, l) => el('div', { cls: 'chips', role: 'group', 'aria-label': label }, ...l.map(([on, t, fn]) => el('button', { type: 'button', 'aria-pressed': String(on), text: t, onclick: fn })));
  function chips(acts, s) {
    if (V.tab === 'films' && !trail.length && !V.found && s) { // all of them, the ones begun, the series
      const now = V.by.watch ? 'watch' : V.kind === 'show' ? 'show' : 'all', l = [[now === 'all', 'All', () => go(home('films'))]];
      if (s.watching) l.push([now === 'watch', `Continue (${s.watching})`, () => go({ ...home('films'), by: { video: 1, watch: 1 } })]); if (s.shows) l.push([now === 'show', 'Series', () => go({ ...home('films'), kind: 'show', by: {} })]);
      if (l.length > 1) acts.push(group('Which videos', l));
    }
    if (V.hero === 'artist') { const flip = (o) => () => { const t = trail; set({ ...V, q: '', sort: '', down: false, ...o }); $('search').value = ''; open(); trail = t; draw(); }; acts.push(group('Songs or albums', [[isSongs(), 'Songs', flip({ kind: 'songs', grid: '' })], [!isSongs(), 'Albums', flip({ kind: 'album', grid: gridOf('album') })]])); }
  }
  function sortBy(k, down) { V.sort = k; V.down = isGroups() ? false : !!down; open(); }

  // ---- searching: all kinds at once, or one of them ----
  let found = null;
  const SCOPES = [['all', 'All'], ['songs', 'Songs'], ['artist', 'Artists'], ['album', 'Albums'], ['lists', 'Playlists'], ['films', 'Videos']];
  ML.found = (n) => { found = n; looking(); };
  function looking() {
    const b = $('scopes'), on = V.kind === 'find' || V.found; b.hidden = !on && !(V.q && trail.length); if (b.hidden) return;
    const now = V.kind === 'find' ? 'all' : V.tab;
    const items = on ? SCOPES.filter(([k]) => k === 'all' || k === now || !found || found[k]).map(([k, t]) => el('button', { type: 'button', cls: 'scope', 'aria-pressed': String(now === k), onclick: () => scope(k) }, t, found && k !== 'all' ? el('span', { cls: 'n', text: (found[k] || 0).toLocaleString() }) : null)) : [el('button', { type: 'button', cls: 'scope', 'aria-pressed': 'true', text: `In “${V.title}”` }), el('button', { type: 'button', cls: 'scope', 'aria-pressed': 'false', text: 'Everywhere', onclick: () => { const q = V.q; trail = []; find(q, home('home')); } })];
    b.replaceChildren(...items);
  }
  function find(q, from) { found = null; set({ tab: 'find', kind: 'find', by: {}, grid: '', title: 'Search', q, sort: '', found: true, from }); open(); }
  function scope(k) { const { q, from } = V, f = from || home('home'); trail = []; if (k === 'all') { set({ tab: 'find', kind: 'find', by: {}, grid: '', title: 'Search', q, sort: '', found: true, from: f }); } else set({ ...home(k), q, found: true, from: f }); open(); $('search').value = q; }
  function typed() {
    const q = $('search').value; if (q === V.q) return;
    if (V.found) { if (!q.trim()) { const f = V.from || home('home'); set({ ...f, q: '' }); open(); } else { V.q = q; V.sort = ''; found = V.kind === 'find' ? found : null; if (V.kind === 'find') { gen++; load(true); } else { open(); counts(q); } } return; }
    if (V.by.watch) { go({ ...home('films'), q }); return; }
    if (trail.length || V.tab === 'films' || V.kind === 'folders') { V.q = q; V.sort = ''; V.down = false; open(); return; } // in what is open
    if (q.trim()) find(q, { ...V, scroll: top() });
  }
  async function counts(q) { const n = (k) => lib('groups', { kind: k, q, n: 1 }).then((r) => r.total), [songs, artistN, album, films] = await run(Promise.all([lib('list', { q, n: 1 }).then((r) => r.total), n('artist'), n('album'), lib('list', { q, by: { video: 1 }, n: 1 }).then((r) => r.total)])) || []; if (V.q !== q || songs === undefined) return; ML.found({ songs, artist: artistN, album, films, lists: S.summary.lists.filter((l) => l.name.toLowerCase().includes(q.toLowerCase())).length }); }

  // ---- nothing to show ----
  const why = () => {
    const s = S && S.summary;
    if (!s) return ['Opening the library', '', ''];
    if (V.q) return ['Nothing found', 'Try fewer words, or part of one. Accents and capitals don’t matter.', ''];
    if (V.by.watch) return ['Nothing to continue', 'Videos you started and didn’t finish are here, on all your computers.', ''];
    if (V.tab === 'films') return ['No videos yet', s.scan ? 'They show here as they are found.' : 'Videos in the library’s folders show here. Add the one they are in.', s.scan ? '' : 'Add a folder'];
    if (V.tab === 'down') return ['Nothing downloaded', 'Songs you download play even when the computer they came from is off. Choose Download in a song’s or a playlist’s menu.', ''];
    if (V.by.list === 'favorites') return ['No favorites yet', 'Press the heart beside a song.', ''];
    if (V.by.list) return ['An empty playlist', 'Drag songs onto its name at the side, or choose Add to playlist in their menu.', ''];
    if (V.kind === 'lists') return ['No playlists yet', 'Playlists are the same on all your computers.', ''];
    if (!s.all && s.scan) return ['Looking for your music', 'Songs show here as they are found. You can go on doing other things.', ''];
    if (!s.all) return ['Your music, from every computer', 'Choose a folder where this computer keeps music or videos; you can add more later. The files stay where they are and are never changed.', 'Add a folder'];
    return ['Nothing here', '', ''];
  };
  function says() { const [t, x, b] = why(); $('emptyTitle').textContent = t; $('emptyText').textContent = x; $('emptyBtn').textContent = b; $('emptyBtn').hidden = !b; }

  // ---- the list ----
  let drawn = 0, first0 = 0, late = false;
  function paint() {
    if (!isList()) return; if (ML.drag) { late = true; return; }
    const list = $('list'), space = $('space'), known = rows.size && [...rows.values()].some(Boolean), none = !total && (known || !S || !S.summary);
    $('empty').hidden = !none; $('listBox').hidden = none; if (none) { says(); return; }
    measure(); cols();
    const pad = V.grid ? 8 : 0, over = V.grid ? 1 : 6, first = Math.max(0, Math.floor(list.scrollTop / G.h) - over) * G.n, last = Math.min(total, (Math.ceil((list.scrollTop + list.clientHeight) / G.h) + over) * G.n);
    space.style.height = `${Math.ceil(total / G.n) * G.h + pad}px`;
    const p = player(), playing = p && p.id, out = []; let lacks = false;
    for (let i = first; i < last; i++) { const r = rowAt(i); out.push(r ? (V.grid ? tile(r, i, playing) : line(r, i, playing)) : el('div', { cls: V.grid ? 'tile ghostly' : 'row ghostly' }, V.grid ? el('div', { cls: 'pic' }) : null)); if (!r) lacks = true; }
    if (lacks) need(); first0 = first;
    out.forEach((e, k) => { const i = first + k; e.style.top = `${Math.floor(i / G.n) * G.h + pad}px`; if (V.grid) { e.style.left = `calc(${((i % G.n) * 100) / G.n}% + 6px)`; e.style.width = `calc(${100 / G.n}% - 12px)`; e.style.height = `${G.h - 8}px`; } });
    const focus = space.contains(document.activeElement); space.replaceChildren(...out); if (focus) list.focus({ preventScroll: true });
    picked(); rail();
  }
  let asked = null;
  function need() { if (asked) return; asked = setTimeout(() => { asked = null; load(); }, 40); }
  // What each column says; a click sorts by it, another the other way round, a third as it was.
  function cols() {
    const c = $('cols'), on = isSongs() && !V.grid && !V.by.watch, k = JSON.stringify([on, V.sort, V.down, inAlbum(), V.by, V.q === '']); c.hidden = !on; if (!on || c.dataset.k === k) return; c.dataset.k = k;
    const h = (key, text, cls, downFirst) => { const is = V.sort === key; return el('button', { type: 'button', cls: `${cls}${is ? ' on' : ''}`, title: `Sort by ${text.toLowerCase()}`, 'aria-label': `${text}${is ? (V.down ? ', last first' : ', first first') : ''}`, onclick: () => (!is ? sortBy(key, downFirst) : V.down === !!downFirst ? sortBy(key, !downFirst) : sortBy('', false)) }, el('span', { cls: 'one', text }), is ? svg(I.chev, `ico${V.down ? '' : ' up'}`) : null); };
    c.replaceChildren(el('span', { cls: 'lead', text: inAlbum() ? '#' : '' }), h('title', 'Title', 'w'), h('artist', 'Artist', 'ar'), h('album', 'Album', 'al'), h('year', 'Year', 'yr', true), el('span', { cls: 'where' }), el('span', { cls: 'acts' }), h('length', 'Time', 'len', true));
    $('list').classList.toggle('album', inAlbum()); c.classList.toggle('album', inAlbum());
  }
  const flags = (r) => [r.dl ? el('span', { cls: 'tag good', text: 'Downloaded' }) : null, r.z ? el('span', { cls: 'tag warn', text: 'Damaged' }) : null, !r.on && !r.gone ? el('span', { cls: 'tag', text: 'Away', title: `On ${nameOf(r.dev)}, which isn’t connected` }) : null, !r.mine && r.on && !r.dl ? el('span', { cls: 'tag', text: nameOf(r.dev), title: `On ${nameOf(r.dev)}` }) : null].filter(Boolean);
  const eq = (on) => el('span', { cls: `eq${on ? '' : ' still'}` }, el('i'), el('i'), el('i'));
  // A song. o: {q: to mark, playing, play, select, menu, ids: what is carried, short: without its columns}
  function songRow(r, i, o) {
    const now = r.i === o.playing, album = !o.short && inAlbum(), go1 = () => (r.on ? run(o.play()) : toast('The computer that has it isn’t connected.', true)), m = o.menu || ((w) => songMenu(w, [r.i], [r]));
    const lead = el('div', { cls: 'lead' }, album ? el('span', { cls: 'num', text: r.n || '' }) : art(r.c && r.on ? r.i : '', r.v ? I.film : I.note), now ? eq(player().playing) : null, el('button', { cls: 'go', type: 'button', tabIndex: -1, 'aria-label': now && player().playing ? 'Pause' : `Play ${r.t}`, title: now && player().playing ? 'Pause' : 'Play', onclick: (e) => { e.stopPropagation(); if (now) ctl({ do: 'toggle' }); else go1(); }, ondblclick: (e) => e.stopPropagation() }, svg(now && player().playing ? I.pause : I.play, 'ico fill')));
    const who = r.v ? ML.ep(r) || r.a || 'Video' : r.a || (r.gone ? '' : 'Unknown artist'), to = (cls, text, fn) => el('span', { cls: `one ${cls}` }, text ? el('span', { cls: fn ? 'to' : '', onclick: fn ? (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.stopPropagation(); fn(); } : undefined }, ...mark(text, o.q)) : null);
    const e = el('div', { cls: `row${o.cls || ''}${now ? ' playing' : ''}${r.on ? '' : ' away'}${o.short ? ' short' : ''}`, role: 'option', 'aria-selected': String(!!o.selected), draggable: !!r.on || !!r.gone, onclick: o.select, ondblclick: go1, oncontextmenu: (ev) => { ev.preventDefault(); m(ev, true); }, ondragstart: (ev) => ML.carry(ev, o.carry ? o.carry() : { ids: async () => [r.i], n: 1, title: r.t }) },
      lead, el('div', { cls: 'w' }, el('div', { cls: 't one' }, ...mark(r.t, o.q)), el('div', { cls: 's one' }, ...mark(who, o.q))), to('ar', who, r.a && !r.v ? () => artist(r) : null), to('al', r.b, r.al ? () => albumOf(r) : null), el('span', { cls: 'yr', text: r.y || '' }), el('div', { cls: 'where' }, ...flags(r).slice(0, 1)),
      el('div', { cls: 'acts' }, r.v ? null : (() => { const b = icon(I.heart, r.fv ? 'Not a favorite' : 'Add to favorites', () => like([r.i], !r.fv), `small heart${r.fv ? ' liked' : ''}`); b.tabIndex = -1; return b; })(), (() => { const b = icon(I.enqueue, 'Add to the queue', () => ML.enqueue([r.i]), 'small add'); b.tabIndex = -1; return b; })(), (() => { const b = icon(I.dots, 'More', (ev) => m(ev.currentTarget), 'small'); b.tabIndex = -1; return b; })()),
      el('span', { cls: 'len', text: r.l ? time(r.l) : '' }));
    return e;
  }
  // Before a menu or carrying: the one under the mouse is chosen, unless it is one of those chosen already.
  const hold = (i) => { if (!sel.has(i)) { sel = new Set([i]); cur = anchor = i; repaint(); } };
  const carryChosen = (i, r) => { hold(i); return { ids: chosen, n: sel.size, title: r.t }; };
  function line(r, i, playing) {
    const cls = `${sel.has(i) ? ' sel' : ''}${cur === i ? ' cur' : ''}`;
    if (r.i) return songRow(r, i, { q: V.q, playing, cls, selected: sel.has(i), select: (e) => choose(e, i), play: () => playFrom(i), carry: () => carryChosen(i, r), menu: (w) => { hold(i); menuOfChosen(w); } });
    const name = r.name || nameOf(r.dev), to = into2(r), sub = V.kind === 'artist' ? `${many(r.n, 'song')}${r.al ? ` · ${many(r.al, 'album')}` : ''}` : V.kind === 'album' ? [r.who, r.y || '', many(r.n, 'song')].filter(Boolean).join(' · ') : many(r.n, 'song'), list = V.kind === 'lists', by = idsBy(to);
    const e = el('div', { cls: `row group${cls}`, role: 'option', draggable: true, onclick: () => { cur = i; go(to, true); }, oncontextmenu: (ev) => { ev.preventDefault(); groupMenu(ev, r, to, list); }, ondragstart: (ev) => ML.carry(ev, { ids: by, n: r.n, title: name }) },
      el('div', { cls: 'lead' }, art(r.c, V.kind === 'folders' ? (V.dev ? I.dir : I.pc) : { lists: r.id === 'favorites' ? I.heart : I.list, genre: I.genre, year: I.year, artist: I.person, album: I.disc }[V.kind] || I.note, V.kind === 'artist' ? 'round' : '', V.kind === 'artist' || V.kind === 'album' ? name : ''), el('button', { cls: 'go', type: 'button', tabIndex: -1, 'aria-label': `Play ${name}`, title: 'Play', onclick: (ev) => { ev.stopPropagation(); run(by().then((x) => playIds(x))); } }, svg(I.play, 'ico fill'))),
      el('div', { cls: 'w' }, el('div', { cls: 't one' }, ...mark(name, V.q)), el('div', { cls: 's one' }, ...mark(sub, V.kind === 'album' ? V.q : ''))), el('div', { cls: 'acts' }, icon(I.enqueue, 'Add to the queue', async () => ML.enqueue(await by()), 'small add'), icon(I.dots, 'More', (ev) => groupMenu(ev.currentTarget, r, to, list))), svg(I.right, 'ico open'));
    return list ? target(e, (ids) => into(r, ids)) : e;
  }
  // Inside an artist, an album…: what is shown then.
  const deeper = { artist: (r) => ({ by: { artist: r.k }, hero: 'artist', cover: r.c }), album: (r) => ({ by: { album: r.k }, hero: 'album', who: r.who, y: r.y, cover: r.c }), genre: (r) => ({ by: { genre: r.k }, hero: 'genre', cover: r.c }), year: (r) => ({ by: { year: Number(r.k) }, hero: 'year', cover: r.c }), show: (r) => ({ by: { video: 1, show: r.k }, hero: 'show', cover: r.c, grid: 'film', tab: 'films' }), list: (r) => ({ by: { list: r.id }, hero: 'list', tab: 'lists' }) };
  const viewOf = (k, r) => ({ ...home(k === 'list' ? 'lists' : k === 'show' ? 'films' : k), kind: 'songs', grid: '', title: r.name, ...deeper[k](r) });
  const into2 = (r) => (V.kind === 'folders' ? (V.dev ? { ...V, at: V.at ? `${V.at}/${r.name}` : r.name, title: r.name, q: '' } : { ...V, dev: r.dev, at: '', title: nameOf(r.dev), q: '' }) : viewOf(V.kind === 'lists' ? 'list' : V.kind, r));
  const inside = (k, r) => go(viewOf(k, r), true);
  const byOf = (v) => (v.kind === 'folders' ? { by: { under: [v.dev, v.at || ''] } } : { by: v.by });
  const idsBy = (v) => async () => (await lib('ids', byOf(v))).ids;
  async function artist(r) { const name = r.A || r.a, g = await run(lib('groups', { kind: 'artist', q: name, n: 50 })), x = g && (g.rows.find((y) => y.name === name) || g.rows[0]); if (x) inside('artist', x); }
  async function albumOf(r) { const g = await run(lib('groups', { kind: 'album', q: r.b, n: 200 })), x = g && g.rows.find((y) => y.k === r.al); if (r.al) inside('album', x || { k: r.al, name: r.b, who: r.A || r.a, c: r.c ? r.i : '' }); }

  const ep = (r) => (r.sh ? `${r.sh} · ${r.sn}x${String(r.en).padStart(2, '0')}` : '');
  // A film, a series, an album or an artist, with its picture. The button on it plays; a click on a film chooses it, as in the list.
  function tile(r, i, playing) {
    const film = !!r.i, wide = V.grid === 'film', name = film ? r.t : r.name, to = film ? null : into2(r), open1 = () => (film ? playFrom(i) : go(to, true)), by = film ? null : idsBy(to);
    const pic = art((film ? r.c && r.on : r.c) ? (film ? r.i : r.c) : '', wide ? I.film : V.grid === 'artist' ? I.person : I.disc, '', wide ? '' : name), left = film && r.at && r.l ? Math.min(100, (r.at / r.l) * 100) : 0;
    const p = el('div', { cls: 'pic' }, pic, film && r.l ? el('span', { cls: 'time', text: time(r.l) }) : null, film && r.h ? el('span', { cls: 'hd', text: r.h >= 2000 || r.w >= 3800 ? '4K' : r.h >= 1000 || r.w >= 1900 ? 'HD' : '' }) : null, film && r.done ? el('span', { cls: 'seen', text: 'Seen' }) : null, el('button', { cls: 'go', type: 'button', tabIndex: -1, 'aria-label': `Play ${name}`, title: 'Play', onclick: (e) => { e.stopPropagation(); if (film) playFrom(i); else run(by().then((x) => playIds(x))); } }, svg(I.play, 'ico fill')));
    if (left) { const b = el('i'); b.style.width = `${left}%`; p.append(el('div', { cls: 'left' }, b)); }
    const sub = film ? [V.by.show !== undefined ? `${r.sn}x${String(r.en).padStart(2, '0')}` : ep(r) || r.a, r.y || ''].filter(Boolean).join(' · ') : V.kind === 'show' ? many(r.n, 'episode') : V.kind === 'artist' ? many(r.n, 'song') : V.hero === 'artist' ? [r.y || '', many(r.n, 'song')].filter(Boolean).join(' · ') : [r.who, r.y || ''].filter(Boolean).join(' · ');
    const m = (w) => { if (!film) return groupMenu(w, r, to); hold(i); return menuOfChosen(w); };
    return el('div', { cls: `tile ${V.grid}${sel.has(i) ? ' sel' : ''}${cur === i ? ' cur' : ''}${film && !r.on ? ' away' : ''}${film && r.i === playing ? ' playing' : ''}`, role: 'option', title: name, draggable: true, onclick: (e) => (film ? choose(e, i) : ((cur = i), open1())), ondblclick: () => film && open1(), oncontextmenu: (e) => { e.preventDefault(); m(e); }, ondragstart: (e) => ML.carry(e, film ? carryChosen(i, r) : { ids: by, n: r.n, title: name }) },
      p, el('div', { cls: 'w' }, el('div', { cls: 't one' }, ...mark(name, V.q)), el('div', { cls: 's one' }, ...(film ? flags(r).slice(0, 1) : []), sub)), el('span', { cls: 'acts' }, film ? null : icon(I.enqueue, 'Add to the queue', async () => ML.enqueue(await by()), 'small add'), icon(I.dots, 'More', (e) => m(e.currentTarget))));
  }

  // ---- choosing songs ----
  function choose(e, i) {
    if (e.shiftKey && anchor >= 0) { if (!e.ctrlKey && !e.metaKey) sel.clear(); for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) sel.add(k); } else if (e.ctrlKey || e.metaKey) { if (sel.has(i)) sel.delete(i); else sel.add(i); anchor = i; } else { sel = new Set([i]); anchor = i; }
    cur = i; repaint();
  }
  // The rows stay: a double click needs the one it began on.
  function repaint() { [...$('space').children].forEach((e, k) => { e.classList.toggle('sel', sel.has(first0 + k)); e.classList.toggle('cur', cur === first0 + k); if (e.hasAttribute('aria-selected')) e.setAttribute('aria-selected', String(sel.has(first0 + k))); }); picked(); }
  async function chosen() {
    const l = [...sel].sort((a, b) => a - b);
    if (l.every((i) => rowAt(i))) return l.map((i) => rowAt(i).i).filter(Boolean);
    const r = await lib('ids', { ...query(), all: 1 }); return l.map((i) => r.ids[i]).filter(Boolean); // some were never drawn
  }
  function picked() {
    const p = $('picked'), n = sel.size;
    p.hidden = n < 2; if (n < 2) return;
    p.replaceChildren(el('b', { cls: 'one', text: `${n.toLocaleString()} chosen` }), btn('Play', async () => playIds(await chosen()), 'primary', I.play), icon(I.enqueue, 'Add to the queue', async () => ML.enqueue(await chosen()), ''), icon(I.plus, 'Add to playlist', async () => addTo(await chosen()), ''), icon(I.heart, 'Add to favorites', async () => like(await chosen(), true), ''), icon(I.dots, 'More', (e) => menuOfChosen(e.currentTarget), ''), icon(I.x, 'Clear the selection', () => { sel.clear(); repaint(); }, ''));
  }
  async function like(ids, on) { await run(lib('fav', ids, on)); if (ids.length > 1 || !on) toast(on ? `${many(ids.length, 'song')} in Favorites.` : 'Not a favorite any more.'); }

  // ---- playing ----
  const playIds = (ids, o = {}) => (ids.length ? ctl({ do: 'play', ids, at: 0, mix: false, ...o }) : toast('Nothing that can be played now.', true));
  const folderQuery = () => (V.kind === 'folders' ? { by: { under: [V.dev, V.at || ''] }, q: V.q } : query());
  async function playQuery(q, mix, from) { const r = await run(lib('ids', { ...q, mix, from })); if (!r) return; playIds(r.ids, { at: r.at, mix: !!mix, order: r.order }); if (r.total > r.ids.length && mix) toast(`Playing ${r.ids.length.toLocaleString()} of them.`); }
  const playAll = (mix) => playQuery(folderQuery(), mix);
  async function playFrom(i) {
    const r = rowAt(i); if (!r || !r.i) return; if (!r.on) { toast('The computer that has it isn’t connected.', true); return; }
    if (V.by.video && V.by.show === undefined && !r.sh) { playIds([r.i]); return; }
    if (V.by.video && r.sh && V.by.show === undefined) { const g = await run(lib('groups', { kind: 'show', q: r.sh, n: 20 })), k = g && g.rows.find((x) => x.name === r.sh), x = k && await run(lib('ids', { by: { video: 1, show: k.k }, from: r.i })); playIds(x && x.ids.length ? x.ids : [r.i], x ? { at: x.at } : {}); return; }
    const o = V.kind === 'folders' ? { by: { in: [V.dev, V.at] }, q: V.q } : query(); const x = await run(lib('ids', { ...o, from: r.i, pos: i })); if (x) playIds(x.ids.length ? x.ids : [r.i], { at: x.at });
  }

  // ---- menus ----
  async function menuOfChosen(where) { const ids = await run(chosen()), some = [...sel].map(rowAt).filter(Boolean); if (ids && ids.length) songMenu(where, ids, some, 1); }
  function songMenu(where, ids, some, listed) {
    const one = ids.length === 1 ? some[0] : null, list = listed && V.by.list;
    menu(where, [
      ['Play', () => playIds(ids)], ['Play next', () => ML.enqueue(ids, true)], ['Add to the queue', () => ML.enqueue(ids)], '-', ['Add to playlist…', () => addTo(ids)], one && one.v ? null : one && one.fv ? ['Not a favorite', () => like(ids, false)] : ['Add to favorites', () => like(ids, true)],
      list ? [list === 'favorites' ? 'Take out of Favorites' : 'Take out of this playlist', () => lib('listRemove', list, ids)] : null, '-',
      some.some((r) => !r.dl && !r.mine) && S.can.files ? ['Download', () => download(ids)] : null, some.some((r) => r.dl) ? ['Remove the download', () => TWINDESK.call('down', { do: 'remove', ids })] : null,
      one && one.v ? [one.done ? 'Mark as not seen' : 'Mark as seen', () => lib('seen', one.i, !one.done)] : null, one && one.v && one.at ? ['Play from the beginning', () => playIds(ids, { pos: 0 })] : null,
      ['Edit details…', () => ML.edit(ids, one)], some.some((r) => !r.v) ? ['Find details online', () => ML.online(ids)] : null, one && !one.gone ? ['Where it is…', () => ML.info(one.i)] : null, '-',
      one && one.a && !one.v ? [`Go to ${one.A || one.a}`, () => artist(one)] : null, one && one.al ? [`Go to ${one.b}`, () => albumOf(one)] : null,
    ]);
  }
  const idsOf = async (o) => (await lib('ids', { ...o, all: 1 })).ids;
  function wholeMenu(where) {
    const q = query(), list = V.by.list;
    menu(where, [['Add all to the queue', async () => ML.enqueue((await lib('ids', q)).ids)], ['Add all to a playlist…', async () => addTo(await idsOf(q))], S.can.files ? ['Download all', async () => download(await idsOf(q))] : null, ['Find details online', async () => ML.online(await idsOf(q))], ['Choose all (Ctrl+A)', selectAll],
      V.tab === 'down' ? '-' : null, V.tab === 'down' ? ['Remove all downloads', () => sure('Remove all downloads?', 'The songs stay on the computers they came from.', 'Remove', () => TWINDESK.call('down', { do: 'removeAll' })), 1] : null,
      ...(list && list !== 'favorites' ? ['-', ['Rename…', () => ask('Rename the playlist', V.title, 'Rename', async (n) => { await lib('listName', list, n); V.title = n; head(); })], ['Delete the playlist', () => dropList(list, V.title, true), 1]] : [])]);
  }
  function groupMenu(where, r, v, list) {
    const o = byOf(v);
    menu(where, [['Play', async () => playIds((await lib('ids', o)).ids)], ['Shuffle', () => playQuery(o, true)], ['Play next', async () => ML.enqueue((await lib('ids', o)).ids, true)], ['Add to the queue', async () => ML.enqueue((await lib('ids', o)).ids)], '-', list ? null : ['Add to playlist…', async () => addTo(await idsOf(o))], S.can.files ? ['Download', async () => download(await idsOf(o))] : null,
      ...(list && r.id !== 'favorites' ? ['-', ['Rename…', () => ask('Rename the playlist', r.name, 'Rename', (n) => lib('listName', r.id, n))], ['Delete', () => dropList(r.id, r.name, V.by.list === r.id), 1]] : [])]);
  }
  function selectAll() { sel = new Set(Array.from({ length: Math.min(total, 5000) }, (_, i) => i)); repaint(); }
  async function download(ids) { const n = await run(TWINDESK.call('down', { do: 'add', ids })); if (n !== undefined) toast(n ? `${many(n, 'song')} on the way to this computer.` : 'Those are here already.'); }
  const dropList = (id, name, away) => sure(`Delete “${name}”?`, 'It goes on all your computers. The songs stay.', 'Delete', async () => { await lib('listDelete', id); if (away) go(home('lists')); });
  const newList = (ids) => ask('New playlist', '', 'Create', async (n) => { await lib('listNew', n, ids); toast(ids.length ? `${many(ids.length, 'song')} in “${n}”.` : `“${n}” is there: drag songs onto it.`); });
  function addTo(ids) {
    if (!ids || !ids.length) return;
    const l = S.summary.lists.slice().sort((a, b) => (b.id === 'favorites') - (a.id === 'favorites'));
    if (!l.length) { newList(ids); return; }
    dialog(`Add ${ids.length === 1 ? 'the song' : many(ids.length, 'song')} to`, l.map((p) => el('button', { cls: 'pick', type: 'button', onclick: () => { $('dlg').close(); run(into(p, ids)); } }, svg(p.id === 'favorites' ? I.heart : I.list), el('span', { cls: 'w one', text: p.name }), el('span', { cls: 'small muted', text: many(p.n, 'song') }))), [no(), yes('New playlist…', () => newList(ids))]);
  }

  // ---- keys and the rest ----
  let typing = null;
  $('search').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(typed, 140); });
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && V.q)) { e.preventDefault(); if (V.kind === 'find') { const x = $('page').querySelector('.card2'); if (x) x.focus(); } else if (isList()) { $('list').focus(); if (cur < 0) move(0); } }
    if (e.key === 'Escape' && $('search').value) { e.stopPropagation(); $('search').value = ''; clearTimeout(typing); typed(); }
  });
  $('back').addEventListener('click', back); $('emptyBtn').addEventListener('click', () => run(ML.addFolder()));
  function move(i, e = {}) { if (!total) return; i = Math.max(0, Math.min(total - 1, i)); const l = $('list'), y = Math.floor(i / G.n) * G.h; if (y < l.scrollTop) l.scrollTop = y; else if (y + G.h > l.scrollTop + l.clientHeight) l.scrollTop = y + G.h - l.clientHeight + (V.grid ? 8 : 0); if (isSongs()) choose({ shiftKey: e.shiftKey }, i); else { cur = i; repaint(); } }
  $('list').addEventListener('keydown', (e) => {
    if (e.target !== $('list')) return;
    const page = Math.max(1, Math.floor($('list').clientHeight / G.h) - 1) * G.n, to = { ArrowDown: cur + G.n, ArrowUp: cur - G.n, ...(V.grid ? { ArrowRight: cur + 1, ArrowLeft: cur - 1 } : {}), PageDown: cur + page, PageUp: cur - page, Home: 0, End: total - 1 }[e.key], ctrl = e.ctrlKey || e.metaKey;
    if (to !== undefined && !ctrl) { e.preventDefault(); move(to, e); } else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); const r = rowAt(cur); if (!r) return; if ((ctrl || e.shiftKey) && r.i) run(chosen().then((ids) => ML.enqueue(ids, e.shiftKey))); else if (r.i) playFrom(cur); else go(into2(r), true); } else if (ctrl && e.key.toLowerCase() === 'a' && isSongs()) { e.preventDefault(); selectAll(); } else if (e.key === 'Delete' && V.by.list && sel.size) chosen().then((ids) => run(lib('listRemove', V.by.list, ids)));
    else if (!ctrl && !e.altKey && letters.length && /^[\p{L}\p{N}]$/u.test(e.key)) { const k = /\d/.test(e.key) ? '#' : e.key.normalize('NFD')[0].toUpperCase(), x = letters.find((l) => l.l === k); if (x) { e.preventDefault(); jump(x.i); move(x.i); bubble(); } } // a letter goes to it
  });
  $('list').addEventListener('scroll', () => { closeMenu(); if (!drawn) drawn = requestAnimationFrame(() => { drawn = 0; paint(); if (!$('rail').hidden && !$('rail').held) { if (Math.abs($('list').scrollTop - lastTop) > G.h * 3 || $('bubble').classList.contains('on')) bubble(); lastTop = $('list').scrollTop; } }); });
  let lastTop = 0, wide = 0;
  ML.sized = () => { if (isList()) paint(); };
  new ResizeObserver(() => { const w = $('list').clientWidth * 1e4 + $('list').clientHeight; if (w !== wide) { wide = w; ML.sized(); } }).observe($('list'));
  ML.late = () => { if (late) { late = false; paint(); } };
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (!$('menu').hidden && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); const b = [...$('menu').querySelectorAll('button')], i = b.indexOf(document.activeElement); b[(i + (e.key === 'ArrowDown' ? 1 : b.length - 1)) % b.length].focus(); return; }
    if ($('dlg').open) return;
    if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); if (ML.stageOpen) ML.showStage(false); $('search').focus(); $('search').select(); } else if (ctrl && e.key.toLowerCase() === 'j') { e.preventDefault(); ML.showQueue($('queue').hidden); } else if (ctrl && e.key === 'ArrowRight' && document.activeElement !== $('search')) { e.preventDefault(); ctl({ do: 'next' }); } else if (ctrl && e.key === 'ArrowLeft' && document.activeElement !== $('search')) { e.preventDefault(); ctl({ do: 'prev' }); } else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    else if (e.key === 'Escape' && document.activeElement !== $('search')) { if (!$('menu').hidden) closeMenu(true); else if (ML.stageOpen) { ML.showStage(false); $('art').focus(); } else if (sel.size > 1) { sel.clear(); repaint(); } else if (trail.length) back(); } else if (e.key === ' ' && !/^(INPUT|SELECT|BUTTON|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); ctl({ do: 'toggle' }); }
  }, true);
  document.addEventListener('pointerdown', (e) => { if (!$('menu').hidden && !$('menu').contains(e.target)) closeMenu(); }, true);
  document.addEventListener('mouseup', (e) => { if (e.button === 3) back(); });
  $('dlg').addEventListener('close', () => { if (V.kind === 'manage') ML.panel(true); });

  // TwinDesk's own colours, and its background under this page: whichever it has now (theme.js).
  async function theme() {
    let d = null;
    try { d = await TWINDESK.call('theme'); } catch (_) { /* its own, then */ }
    if (!d || !d.vars || !d.vars['--text']) return;
    const r = document.documentElement, v = d.vars;
    // TwinDesk's --accent-text is the accent made readable as text; what is written on the accent is white, or black on a light one.
    const on = (c) => { const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const [r, g, b] = [...x.getImageData(0, 0, 1, 1).data].map((n) => (n / 255) ** 2.2); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#000' : '#fff'; };
    for (const [k, x] of Object.entries({ '--fg': v['--text'], '--mut': v['--muted'], '--line': v['--line'], '--card': d.card, '--ctl': v['--control'], '--acc': v['--accent'], '--accFg': on(v['--accent']), '--bad': v['--bad'], '--good': v['--good'], '--warn': v['--warn'] })) if (x) r.style.setProperty(k, x);
    r.style.colorScheme = d.dark ? 'dark' : 'light';
    for (const [k, x] of Object.entries(d.as || {})) for (const [p, y] of Object.entries(x)) if (y) r.style.setProperty(`--${k}-${p}`, y);
    // Menus, dialogs and messages lie over the page: TwinDesk's colour for them, never see-through (its glass look has it so).
    const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    for (const c of [d.dark ? '#232327' : '#fbfbfe', d.as && d.as.opt && d.as.opt.bg]) if (c) { x.fillStyle = c; x.fillRect(0, 0, 1, 1); }
    r.style.setProperty('--solid', `rgb(${[...x.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',')})`);
    if (d.font) document.body.style.fontFamily = d.font;
    r.classList.add('dressed');
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { setTimeout(theme, 300); });
  window.addEventListener('focus', theme); document.addEventListener('visibilitychange', () => { if (!document.hidden) theme(); });

  // What this page shows went on on another computer: it goes along, or it would show the one left behind, paused.
  let went = -1;
  function follow() {
    const m = S.moved, n = m ? m.n : 0; if (n === went) return;
    const first = went < 0; went = n; if (first || !m || !S.players.some((p) => p.dev === m.to)) return;
    const mine = (ML.dev || S.me) === m.from; if (mine) ML.dev = m.to === S.me ? '' : m.to;
    if ((ML.dev || S.me) === m.to) { ML.queueFrom(); toast(`Now playing on ${m.to === S.me ? 'this computer' : nameOf(m.to)}.`); }
  }

  Object.assign(ML, { player, nameOf, ctl, go, home, inside, viewOf, scope, artist, album: albumOf, ep, songRow, songMenu, groupMenu, playIds, playQuery, addTo, newList, like, paint });
  let rev = -1, sideKey = '', songNow = '', kept = -1;
  TWINDESK.onState((s) => {
    if (!s) return; S = ML.S = s; ML.at = Date.now(); follow();
    const x = s.summary, p = player(), n = s.broken || s.note || s.down.note || (p && p.note) || '', now = p ? `${p.id}${p.playing}` : '';
    $('note').hidden = !n; $('note').textContent = n;
    ML.bar(); ML.stage(); ML.queue();
    if (!x) { draw(); return; }
    const k = JSON.stringify([x.lists, x.films > 0, x.online.review, s.down.waiting]); if (k !== sideKey && !ML.drag) { sideKey = k; side(); }
    if (x.rev !== rev || s.down.n !== kept) { const first = rev < 0; rev = x.rev; kept = s.down.n; if (first) open(); else if (V.kind !== 'manage') { gen++; load(true); } } else if (V.kind === 'home') ML.homePage(); else if (now !== songNow) { if (V.kind === 'find') ML.findPage(true); else paint(); }
    songNow = now; head(); ML.panel(); if (V.kind === 'home') blank();
  });
  if (note('queue') === '1') { $('queue').hidden = false; $('app').classList.add('queued'); $('queueBtn').setAttribute('aria-pressed', 'true'); }
  theme(); draw();
})();
