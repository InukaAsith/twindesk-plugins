// Shared notepad's page. GPL-3.0, see LICENSE. It talks to main.js only through TwinDesk.call and TwinDesk.onState.
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const box = $('text'), edwrap = $('edwrap'), titleIn = $('title'), metaEl = $('meta');
  const listEl = $('list'), searchIn = $('search'), sortSel = $('sort'), countEl = $('count'), noMatch = $('noMatch');
  const bar = $('bar'), empty = $('empty'), statusEl = $('status'), statsEl = $('stats');
  const syncPill = $('sync'), syncText = $('syncText'), offEl = $('off');
  const ask = $('ask'), askText = $('askText');
  const toast = $('toast'), toastText = $('toastText'), toastUndo = $('toastUndo');
  const findBar = $('find'), findIn = $('findIn'), findCount = $('findCount');

  let notes = [], cur = null, me = '';
  let dirty = false, titleDirty = false, saving = false, again = false, failed = false;
  let canAdd = false;
  let timer = null, opening = null, lastId = null, pendingAsk = null, clip = true;
  let prefs = { font: 'mono', size: 14, wrap: true, sort: 'edited' }, prefsPending = 0;
  let query = '', matches = null, searchTimer = null, searchSeq = 0;
  let listKey = '', seen = null, lastStatus = '', undoFn = null, toastTimer = null, raf = 0;
  const flash = new Set();
  const known = new Map(); // the first 16 of a SHA-256 -> {sha, name, size}: every file seen, for the pictures in the text
  let base = new Set(); // the pictures in the open note's text as last read or saved
  const ed = Editor(box, { draw: (img) => drawPicture(img), changed: () => { if (!cur) return; dirty = true; say('Editing…', 'busy'); schedule(); soon(); renderList(); } });
  const typing = () => document.activeElement === box;
  function toText() { const p = ed.selection(); box.focus({ preventScroll: true }); ed.select(p[0], p[1]); }
  let keysNamed = false;
  const find = { open: false, hits: [], i: -1, len: 0 };
  const MAX_HITS = 2000;

  // On a phone: the list, then the note, one at a time (style.css, .phone). Back goes to the list.
  const phone = TwinDesk.phone || null;
  if (phone) {
    const r = document.documentElement;
    r.classList.add('phone'); r.classList.toggle('dark', TwinDesk.look.dark); r.classList.toggle('light', !TwinDesk.look.dark);
    r.style.setProperty('--acc', TwinDesk.look.accent);
    phone.onBack(() => {
      if (viewer.open) { viewer.close(); return true; }
      if (find.open) { closeFind(false); return true; }
      if (!r.classList.contains('open')) return false;
      toList(); return true;
    });
    $('back').hidden = false;
    $('back').addEventListener('click', () => toList());
    $('talk').hidden = !phone.can('voice');
    // Spoken words where the cursor is.
    $('talk').addEventListener('click', async () => {
      if (!cur) return;
      const id = cur.id, at = ed.selection()[1];
      try {
        const t = await phone.voice();
        if (!t || !cur || cur.id !== id) return;
        const gap = at && !/\s$/.test(ed.plain().slice(0, at)) ? ' ' : '';
        ed.select(at); ed.insert(gap + t);
      } catch (e) { say(msg(e), 'bad'); }
    });
  }
  function toList() { hideAsk(); document.documentElement.classList.remove('open'); box.blur(); saveNow().then(() => { if (dirty || titleDirty) return; cur = null; lastId = null; render(); }); }

  const accent = new URLSearchParams(location.search).get('accent') || '';
  if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--acc', accent);

  // On a Mac the shortcuts are with Command.
  function nameKeys(mac) {
    if (keysNamed || !mac) return;
    keysNamed = true;
    const name = (t) => t.replace(/Ctrl\+Shift\+/g, '⇧⌘').replace(/Ctrl\+/g, '⌘');
    for (const el of document.querySelectorAll('[title*="Ctrl+"]')) el.title = name(el.title);
    for (const el of document.querySelectorAll('#keys dt')) el.textContent = name(el.textContent);
  }

  const call = (op, args) => TwinDesk.call(op, args || {});
  const msg = (e) => (e && e.message) || String(e);
  const nf = (n) => n.toLocaleString();
  const plural = (n, one, many) => nf(n) + ' ' + (n === 1 ? one : many);
  function say(t, kind) {
    if (t !== lastStatus) { lastStatus = t; statusEl.textContent = t; }
    statusEl.dataset.kind = kind || '';
  }

  function ago(ts) {
    if (!ts) return '';
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    if (s < 172800) return 'yesterday';
    const d = new Date(ts);
    const opt = d.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' };
    return 'on ' + d.toLocaleDateString(undefined, opt);
  }
  const whereName = (name) => (!name ? '' : name === me ? 'here' : 'on ' + name);

  // Text with the search words marked (built from text nodes: nothing a note holds is read as HTML).
  function withMarks(el, text, q) {
    el.textContent = '';
    if (!q) { el.textContent = text; return; }
    const low = text.toLowerCase();
    let i = 0, j;
    while ((j = low.indexOf(q, i)) >= 0) {
      if (j > i) el.append(text.slice(i, j));
      const m = document.createElement('mark');
      m.textContent = text.slice(j, j + q.length);
      el.append(m);
      i = j + q.length;
    }
    if (i < text.length) el.append(text.slice(i));
  }

  // ---- the list ----
  function shown() {
    let a = notes.slice();
    if (matches) a = a.filter((n) => matches.has(n.id));
    if (prefs.sort === 'edited') a.sort((x, y) => y.updatedAt - x.updatedAt);
    else if (prefs.sort === 'title') a.sort((x, y) => x.title.localeCompare(y.title, undefined, { numeric: true, sensitivity: 'base' }));
    return a;
  }

  function renderList() {
    const a = shown();
    const q = query.trim().toLowerCase();
    countEl.textContent = matches ? plural(a.length, 'match', 'matches') : plural(notes.length, 'note', 'notes');
    noMatch.hidden = !(matches && !a.length && notes.length);
    if (!noMatch.hidden) noMatch.textContent = 'No notes match “' + query.trim() + '”.';
    const key = JSON.stringify([cur && cur.id, q, Math.floor(Date.now() / 30000), [...flash],
      a.map((n) => [n.id, n.title, n.snippet, n.updatedAt, n.byName, (n.files || []).length])]);
    if (key === listKey) return;
    listKey = key;
    const focused = document.activeElement && document.activeElement.classList.contains('item') ? document.activeElement.dataset.id : null;
    const active = a.some((n) => cur && n.id === cur.id) ? cur.id : (a[0] && a[0].id);
    const els = a.map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'item' + (flash.has(n.id) ? ' flash' : '');
      b.dataset.id = n.id;
      b.tabIndex = n.id === active ? 0 : -1;
      if (cur && cur.id === n.id) b.setAttribute('aria-current', 'true');
      const t = document.createElement('span'); t.className = 't'; withMarks(t, n.title, q);
      const s = document.createElement('span'); s.className = 's' + (n.snippet ? '' : ' none');
      withMarks(s, n.snippet || ((n.files || []).length ? n.files[0].name : 'Empty note'), n.snippet ? q : '');
      const m = document.createElement('span'); m.className = 'm';
      const nFiles = (n.files || []).length;
      m.textContent = ago(n.updatedAt) + (n.byName ? ' · ' + n.byName : '') + (nFiles ? ' · ' + plural(nFiles, 'file', 'files') : '');
      b.append(t, s, m);
      b.title = n.title;
      b.addEventListener('click', () => openNote(n.id));
      return b;
    });
    listEl.replaceChildren(...els);
    if (focused) { const f = els.find((b) => b.dataset.id === focused); if (f) f.focus(); }
  }

  function renderMeta() {
    if (!cur) { metaEl.textContent = ''; return; }
    const w = whereName(cur.byName);
    metaEl.textContent = 'Edited ' + ago(cur.updatedAt) + (w ? ' ' + w : '') + (cur.createdAt ? ' · created ' + ago(cur.createdAt) : '');
  }

  function renderStats() {
    if (!cur) { statsEl.textContent = ''; return; }
    const v = ed.plain().replace(/\uFFFC/g, '');
    const words = (v.match(/\S+/g) || []).length;
    const lines = v ? v.split('\n').length : 0;
    let t = plural(words, 'word', 'words') + ' · ' + plural(v.length, 'character', 'characters') + ' · ' + plural(lines, 'line', 'lines');
    const [from, to] = ed.selection();
    const sel = to - from;
    if (sel && typing()) t = nf(sel) + ' selected · ' + t;
    statsEl.textContent = t;
  }
  function soon() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; renderStats(); if (find.open) runFind(false); });
  }

  function renderSync(s) {
    const shared = Array.isArray(s.shared) ? s.shared : [];
    const off = Array.isArray(s.off) ? s.off : [];
    if (s.syncing) { syncPill.dataset.kind = 'busy'; syncText.textContent = shared.length ? 'Syncing with ' + shared.join(', ') + '…' : 'Syncing…'; }
    else if (shared.length) { syncPill.dataset.kind = 'good'; syncText.textContent = 'Shared with ' + shared.join(', '); }
    else { syncPill.dataset.kind = ''; syncText.textContent = 'Only on ' + (me || 'this computer') + ' for now'; }
    syncPill.title = syncText.textContent;
    offEl.hidden = !off.length;
    offEl.textContent = off.length ? 'Off on ' + off.join(', ') + ': turn Shared notepad on there to share' : '';
  }

  function render() {
    const has = !!cur;
    bar.hidden = !has; edwrap.hidden = !has; empty.hidden = has || notes.length > 0;
    if (!has) { hideAsk(); closeFind(false); }
    renderList(); renderMeta(); renderStats(); renderFiles();
  }

  // ---- view choices (kept per computer by the plugin) ----
  function applyPrefs() {
    edwrap.classList.toggle('sans', prefs.font === 'sans');
    edwrap.classList.toggle('nowrap', !prefs.wrap);
    edwrap.style.setProperty('--ed-size', prefs.size + 'px');
    $('wrap').setAttribute('aria-pressed', String(!!prefs.wrap));
    $('font').setAttribute('aria-pressed', String(prefs.font === 'mono'));
    $('smaller').disabled = prefs.size <= 11;
    $('bigger').disabled = prefs.size >= 22;
    $('smaller').title = 'Smaller text (now ' + prefs.size + ' px)';
    $('bigger').title = 'Bigger text (now ' + prefs.size + ' px)';
    if (sortSel.value !== prefs.sort) sortSel.value = prefs.sort;
    if (find.open) { paintHl(); }
  }
  function setPref(p) {
    prefs = Object.assign({}, prefs, p);
    applyPrefs(); listKey = ''; renderList();
    prefsPending++;
    call('prefs', p).catch((e) => say(msg(e), 'bad')).finally(() => { prefsPending--; });
  }

  // ---- opening and saving ----
  function show(d) {
    const same = cur && cur.id === d.id && typing();
    const [s, e] = ed.selection(), st = box.scrollTop;
    if (!cur || cur.id !== d.id) forget();
    cur = { id: d.id, updatedAt: d.updatedAt, createdAt: d.createdAt, byName: d.byName };
    // A picture its text has no place for (added by an earlier version, or while another computer was typing): at the end.
    const n = notes.find((x) => x.id === d.id), list = (n && n.files) || [];
    learn(list);
    let text = d.text;
    for (const f of list) if (isPicture(f) && !picturesIn(text).has(f.sha)) text += (text && !text.endsWith('\n') ? '\n' : '') + ed.mark(f) + '\n';
    base = picturesIn(text);
    ed.set(text, (k) => known.get(k));
    if (same) { ed.select(s, e); box.scrollTop = st; }
    else box.scrollTop = 0;
    titleIn.value = d.title;
    dirty = false; titleDirty = false;
    if (find.open) runFind(false);
  }

  async function openNote(id) {
    if (cur && cur.id === id) { if (phone) document.documentElement.classList.add('open'); return; }
    await saveNow();
    hideAsk();
    opening = id;
    try {
      const d = await call('get', { id: id });
      if (opening !== id) return;
      show(d); lastId = id; say('');
      if (phone) document.documentElement.classList.add('open');
    } catch (e) { say(msg(e), 'bad'); }
    finally { if (opening === id) opening = null; }
    render();
  }

  function schedule() { clearTimeout(timer); timer = setTimeout(saveNow, 500); }

  async function saveNow() {
    clearTimeout(timer); timer = null;
    if (!cur || (!dirty && !titleDirty)) return;
    if (saving) { again = true; return; }
    saving = true;
    const id = cur.id, body = { id: id };
    let now = null;
    if (dirty) {
      body.text = ed.value;
      now = picturesIn(body.text);
      const has = new Set(filesOf(id).map((f) => f.sha));
      body.gone = [...base].filter((x) => !now.has(x));
      body.back = [...now].filter((x) => !has.has(x)).map((x) => known.get(x.slice(0, 16)));
    }
    if (titleDirty) body.title = titleIn.value;
    say('Saving…', 'busy');
    try {
      const m = await call('save', body);
      failed = false;
      if (cur && cur.id === id) {
        cur.updatedAt = m.updatedAt; cur.byName = m.byName;
        if (body.text !== undefined && ed.value === body.text) dirty = false;
        if (now) base = now;
        if (body.title !== undefined && titleIn.value === body.title) titleDirty = false;
      }
      notes.forEach((n) => { if (n.id === m.id) Object.assign(n, m); });
      if (seen) seen.set(m.id, m.updatedAt);
      if (dirty || titleDirty) say('Editing…', 'busy'); else say('Saved', 'good');
      render();
    } catch (e) {
      failed = true;
      say(/isn’t there any more/.test(msg(e)) ? 'This note was deleted on another computer. Copy your text to keep it.'
        : 'Not saved: ' + msg(e), 'bad');
    } finally {
      saving = false;
      if (again) { again = false; saveNow(); } else if (!failed) catchUp().then(render); // what came meanwhile
    }
  }

  // The open note as changed elsewhere, once nothing here waits to be saved: newer, or with a picture its text here has no
  // place for (added there while this one was typed in).
  async function catchUp() {
    const m = cur && notes.find((n) => n.id === cur.id);
    const busy = () => dirty || titleDirty || saving || adding.some((a) => cur && a.id === cur.id);
    if (!m || busy()) return;
    const lost = (m.files || []).some((f) => isPicture(f) && !picturesIn(ed.value).has(f.sha));
    if (m.updatedAt <= cur.updatedAt && !lost) return;
    try {
      const d = await call('get', { id: m.id });
      if (busy() || !cur || cur.id !== d.id || (d.updatedAt <= cur.updatedAt && !lost)) return;
      show(d); say('Updated ' + whereName(d.byName || '') || 'Updated', 'good');
    } catch (e) { /* gone meanwhile: the next state says so */ }
  }

  async function onState(s) {
    if (!s) return;
    me = s.me || '';
    nameKeys(s.mac);
    const next = Array.isArray(s.notes) ? s.notes : [];
    if (seen) {
      for (const n of next) {
        const p = seen.get(n.id);
        if ((p == null || n.updatedAt > p) && n.byName && n.byName !== me) {
          flash.add(n.id);
          setTimeout(() => { flash.delete(n.id); listKey = ''; renderList(); }, 1700);
        }
      }
    }
    seen = new Map(next.map((n) => [n.id, n.updatedAt]));
    notes = next;
    clip = s.clipboard !== false;
    canAdd = s.files === true;
    $('attach').hidden = !canAdd;
    if (s.prefs && !prefsPending) { prefs = Object.assign({}, prefs, s.prefs); applyPrefs(); }
    renderSync(s);
    if (query.trim()) scheduleSearch();
    if (failed && (dirty || titleDirty) && !saving) saveNow();
    if (cur && !notes.some((n) => n.id === cur.id)) {
      if (dirty) say('This note was deleted on another computer. Copy your text to keep it.', 'bad');
      else { cur = null; say(''); document.documentElement.classList.remove('open'); }
    }
    if (!cur && notes.length && !opening && !phone) {
      const a = shown();
      const ids = notes.map((n) => n.id);
      await openNote(ids.indexOf(lastId) >= 0 ? lastId : (a[0] || notes[0]).id);
    } else if (cur) await catchUp();
    render();
  }

  async function newNote() {
    await saveNow();
    if (query) { searchIn.value = ''; query = ''; searchSeq++; matches = null; }
    try {
      const d = await call('new', {});
      if (!notes.some((n) => n.id === d.id)) notes.push(d);
      await openNote(d.id);
      titleIn.focus(); titleIn.select();
    } catch (e) { say(msg(e), 'bad'); }
  }

  // ---- search the notes ----
  function scheduleSearch() { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 150); }
  async function runSearch() {
    const q = query.trim();
    const seq = ++searchSeq;
    if (!q) { matches = null; render(); return; }
    try {
      const ids = await call('search', { q: q });
      if (seq !== searchSeq) return;
      matches = new Set(ids);
    } catch (e) { say(msg(e), 'bad'); }
    render();
  }
  function clearSearch() { searchIn.value = ''; query = ''; searchSeq++; matches = null; render(); }
  searchIn.addEventListener('input', () => {
    query = searchIn.value;
    if (!query.trim()) clearSearch(); else scheduleSearch();
  });
  searchIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = shown()[0];
      const q = query.trim();
      if (first) openNote(first.id).then(() => { if (q) openFind(q); else toText(); });
    } else if (e.key === 'Escape' && searchIn.value) {
      e.preventDefault(); clearSearch();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const f = listEl.querySelector('.item[tabindex="0"]') || listEl.querySelector('.item');
      if (f) f.focus();
    }
  });
  sortSel.addEventListener('change', () => setPref({ sort: sortSel.value }));

  listEl.addEventListener('keydown', (e) => {
    const items = [...listEl.querySelectorAll('.item')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    let j = null;
    if (e.key === 'ArrowDown') j = Math.min(items.length - 1, i + 1);
    else if (e.key === 'ArrowUp') { if (i === 0) { e.preventDefault(); searchIn.focus(); return; } j = i - 1; }
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = items.length - 1;
    else if (e.key === 'ArrowRight') { e.preventDefault(); toText(); return; }
    if (j == null) return;
    e.preventDefault();
    const id = items[j].dataset.id;
    items[j].focus();
    openNote(id).then(() => { const b = listEl.querySelector('.item[data-id="' + id + '"]'); if (b) b.focus(); });
  });

  // ---- find in the note: the matches are marked by the browser, without touching the text ----
  function paintHl() {
    const q = findIn.value;
    findCount.textContent = !q ? '' : find.hits.length
      ? nf(find.i + 1) + ' of ' + nf(find.hits.length) + (find.hits.length >= MAX_HITS ? '+' : '')
      : 'No matches';
    findCount.classList.toggle('none', !!q && !find.hits.length);
    CSS.highlights.delete('hit'); CSS.highlights.delete('hit-now');
    if (!find.open || !find.hits.length) return;
    // From the match in view, those around it: a range for each of 2000 in a long note takes too long.
    const near = find.hits.map((h, k) => [h, k]).slice(Math.max(0, find.i - 150), find.i + 150).filter((x) => x[1] !== find.i);
    if (near.length) CSS.highlights.set('hit', new Highlight(...near.map((x) => ed.range(x[0], x[0] + find.len))));
    CSS.highlights.set('hit-now', new Highlight(ed.range(find.hits[find.i], find.hits[find.i] + find.len)));
  }
  function runFind(jump) {
    const q = findIn.value.toLowerCase();
    const v = ed.plain().toLowerCase();
    const prev = find.hits[find.i];
    const hits = [];
    if (q) { let i = 0, j; while (hits.length < MAX_HITS && (j = v.indexOf(q, i)) >= 0) { hits.push(j); i = j + q.length; } }
    find.hits = hits; find.len = q.length;
    if (!hits.length) find.i = -1;
    else {
      const from = jump ? ed.selection()[0] : (prev != null ? prev : 0);
      const k = hits.findIndex((h) => h >= from);
      find.i = k < 0 ? 0 : k;
    }
    paintHl();
    if (jump) scrollToHit();
  }
  function scrollToHit() {
    if (find.i < 0) return;
    const h = find.hits[find.i];
    ed.reveal(ed.range(h, h + find.len));
    if (!prefs.wrap) box.scrollLeft += ed.range(h, h + find.len).getBoundingClientRect().left - box.getBoundingClientRect().left - box.clientWidth / 2;
  }
  function step(d) {
    if (!find.hits.length) return;
    find.i = (find.i + d + find.hits.length) % find.hits.length;
    paintHl(); scrollToHit();
  }
  function openFind(prefill) {
    if (!cur) return;
    find.open = true; findBar.hidden = false;
    $('findBtn').setAttribute('aria-pressed', 'true');
    let v = prefill;
    if (v == null && typing()) {
      const sel = ed.plain().slice(...ed.selection()).replace(/\uFFFC/g, '\n');
      if (sel && sel.length < 100 && sel.indexOf('\n') < 0) v = sel;
    }
    if (v != null) findIn.value = v;
    findIn.focus(); findIn.select();
    runFind(true);
  }
  function closeFind(select) {
    if (!find.open) return;
    const h = find.hits[find.i], len = find.len;
    find.open = false; findBar.hidden = true; find.hits = []; find.i = -1;
    $('findBtn').setAttribute('aria-pressed', 'false');
    paintHl();
    if (select && cur) { toText(); if (h != null) ed.select(h, h + len); }
  }
  findIn.addEventListener('input', () => runFind(true));
  findIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); closeFind(true); }
  });
  $('findNext').addEventListener('click', () => step(1));
  $('findPrev').addEventListener('click', () => step(-1));
  $('findClose').addEventListener('click', () => closeFind(true));
  $('findBtn').addEventListener('click', () => { if (find.open) closeFind(true); else openFind(); });

  // ---- confirm and undo ----
  function askFirst(text, yesLabel, fn) {
    hideToast();
    pendingAsk = fn;
    askText.textContent = text;
    $('askYes').textContent = yesLabel;
    ask.hidden = false;
    $('askNo').focus();
  }
  function hideAsk() { if (!ask.hidden) { ask.hidden = true; pendingAsk = null; } }
  function showToast(text, fn) {
    clearTimeout(toastTimer);
    undoFn = fn || null;
    toastText.textContent = text;
    toastUndo.hidden = !fn;
    toast.hidden = false;
    say(text);
    toastTimer = setTimeout(hideToast, 10000);
  }
  function hideToast() { clearTimeout(toastTimer); toast.hidden = true; undoFn = null; }
  toastUndo.addEventListener('click', () => { const fn = undoFn; hideToast(); if (fn) fn(); });
  $('toastClose').addEventListener('click', hideToast);
  $('askYes').addEventListener('click', () => { const fn = pendingAsk; hideAsk(); if (fn) fn(); });
  $('askNo').addEventListener('click', () => { hideAsk(); toText(); });
  ask.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); hideAsk(); toText(); } });

  async function bringBack(title, text, files) {
    try {
      const d = await call('new', { title: title, text: text, files: files || [] });
      if (!notes.some((n) => n.id === d.id)) notes.push(d);
      await openNote(d.id);
      say('Brought back “' + d.title + '”', 'good');
    } catch (e) { say(msg(e), 'bad'); }
  }

  // ---- editing ----
  document.addEventListener('selectionchange', soon);
  for (const ev of ['focus', 'blur']) box.addEventListener(ev, soon);
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && find.open) { e.preventDefault(); closeFind(false); } });
  titleIn.addEventListener('input', () => {
    if (!cur) return;
    titleDirty = true; say('Editing…', 'busy'); schedule();
    notes.forEach((n) => { if (n.id === cur.id) n.title = titleIn.value || 'Untitled'; });
    renderList();
  });
  titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); toText(); } });
  $('add').addEventListener('click', newNote);
  $('add2').addEventListener('click', newNote);

  $('copy').addEventListener('click', async () => {
    if (!cur) return;
    await saveNow();
    if (clip) {
      try { const r = await call('copy', { id: cur.id }); say('Copied ' + plural(r.copied, 'character', 'characters'), 'good'); return; }
      catch (e) { say(msg(e), 'bad'); return; }
    }
    if (phone && phone.can('clipboard')) { const w = readable(ed.value); try { await phone.copy(w); say('Copied ' + plural(w.length, 'character', 'characters'), 'good'); } catch (e) { say(msg(e), 'bad'); } return; }
    toText(); ed.select(0, ed.plain().length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    say(ok ? 'Copied ' + plural(ed.plain().length, 'character', 'characters') : 'Text selected: copy it now', ok ? 'good' : '');
  });
  $('dup').addEventListener('click', async () => {
    if (!cur) return;
    await saveNow();
    try {
      const d = await call('duplicate', { id: cur.id });
      if (!notes.some((n) => n.id === d.id)) notes.push(d);
      await openNote(d.id);
      say('Made a copy: “' + d.title + '”', 'good');
    } catch (e) { say(msg(e), 'bad'); }
  });
  $('export').addEventListener('click', async () => {
    if (!cur) return;
    await saveNow();
    if (phone) { phone.share({ title: titleIn.value, text: readable(ed.value) }).catch((e) => say(msg(e), 'bad')); return; }
    try {
      const r = await call('export', { id: cur.id });
      say('Exported to ' + r.file + (r.missing ? ' (' + plural(r.missing, 'file isn’t', 'files aren’t') + ' here yet)' : ''), 'good');
    }
    catch (e) { say(msg(e), 'bad'); }
  });
  $('wrap').addEventListener('click', () => setPref({ wrap: !prefs.wrap }));
  $('font').addEventListener('click', () => setPref({ font: prefs.font === 'mono' ? 'sans' : 'mono' }));
  $('smaller').addEventListener('click', () => setPref({ size: Math.max(11, prefs.size - 1) }));
  $('bigger').addEventListener('click', () => setPref({ size: Math.min(22, prefs.size + 1) }));

  $('clear').addEventListener('click', () => {
    if (!cur) return;
    if (!ed.value) { say('This note is already empty'); return; }
    const id = cur.id, old = ed.value, title = titleIn.value || 'Untitled';
    const had = filesOf(id).filter((f) => picturesIn(old).has(f.sha));
    ed.replace(''); saveNow(); renderStats(); toText();
    if (find.open) runFind(false);
    showToast('Cleared “' + title + '” on every computer.', async () => {
      if (cur && cur.id === id) { ed.replace(old); await saveNow(); renderStats(); say('Text brought back', 'good'); return; }
      try { await call('save', { id: id, text: old, back: had }); await openNote(id); say('Text brought back', 'good'); }
      catch (e) { await bringBack(title, old, had); }
    });
  });
  $('del').addEventListener('click', () => {
    if (!cur) return;
    const id = cur.id;
    askFirst('Delete “' + (titleIn.value || 'Untitled') + '” from every computer?', 'Delete', async () => {
      const title = titleIn.value || 'Untitled', old = ed.value, had = filesOf(id);
      try {
        clearTimeout(timer);
        await call('delete', { id: id });
        if (cur && cur.id === id) { cur = null; dirty = false; titleDirty = false; }
        notes = notes.filter((n) => n.id !== id);
        const next = phone ? null : shown()[0] || notes[0];
        if (phone) document.documentElement.classList.remove('open');
        if (next) await openNote(next.id);
        render();
        showToast('Deleted “' + title + '” from every computer.', () => bringBack(title, old, had));
      } catch (e) { say(msg(e), 'bad'); }
    });
  });

  // ---- pictures and files ----
  const filesEl = $('files'), viewer = $('viewer'), dropEl = $('dropHere');
  const PICTURE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif' };
  const SHOW_MAX = 40 * 1024 * 1024; // a bigger picture goes under the note, as a file
  const urls = new Map(); // sha -> a promise of its blob: address, for the open note
  const adding = []; // {id, name, pc}: on their way in from this page
  let filesKey = '', viewing = null, dragging = 0;

  const typeOf = (name) => PICTURE[(/\.([a-z0-9]+)$/i.exec(name) || [])[1]?.toLowerCase()] || '';
  const isPicture = (f) => !!typeOf(f.name) && f.size <= SHOW_MAX;
  const bytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  function filesOf(id) { const n = notes.find((x) => x.id === id); return ((n && n.files) || []).map((f) => ({ sha: f.sha, name: f.name, size: f.size })); }

  // To a phone bytes go as base64: its messages are text.
  const unpack = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const pack = (b) => { let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(t); };

  function address(f) {
    if (!urls.has(f.sha)) {
      const p = (async () => {
        const parts = [];
        let at = 0, r;
        do { r = await call('read', { sha: f.sha, at: at }); const b = phone ? unpack(r.b) : r.b; parts.push(b); at += b.length; if (!b.length) break; } while (r.more);
        return URL.createObjectURL(new Blob(parts, { type: typeOf(f.name) }));
      })();
      urls.set(f.sha, p);
      p.catch(() => urls.delete(f.sha));
    }
    return urls.get(f.sha);
  }
  function forget() {
    for (const p of urls.values()) p.then((u) => URL.revokeObjectURL(u), () => {});
    urls.clear();
  }
  function learn(list) { for (const f of list) known.set(f.sha.slice(0, 16), { sha: f.sha, name: f.name, size: f.size }); }
  function picturesIn(text) {
    const out = new Set();
    for (const m of text.matchAll(/\]\(td-file:([0-9a-f]{16})\)/g)) { const f = known.get(m[1]); if (f) out.add(f.sha); }
    return out;
  }

  // ---- a picture in the text: itself, or a box that says why it isn't there yet ----
  const boxes = new Map();
  function textBox(words) {
    if (!boxes.has(words)) {
      const safe = (words.length > 46 ? words.slice(0, 45) + '…' : words).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
      boxes.set(words, URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="340" height="60"><rect x="1" y="1" width="338" height="58" rx="10" fill="#8883" stroke="#888" stroke-dasharray="4 4"/><text x="170" y="35" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" fill="#888">' + safe + '</text></svg>'], { type: 'image/svg+xml' })));
    }
    return boxes.get(words);
  }
  const say2 = (img, words, title) => { img.shows = ''; img.className = 'wait'; img.src = textBox(words); img.title = title || ''; };
  function drawPicture(img) {
    const f = img.file, n = cur && notes.find((x) => x.id === cur.id);
    const now = ((n && n.files) || []).find((x) => x.sha === f.sha);
    if (now && !now.here) { say2(img, f.name + (now.pc != null ? ' · coming ' + now.pc + '%' : ' · not here yet'), 'It comes when a computer that has it is connected'); return; }
    if (img.shows === f.sha) return;
    img.shows = f.sha;
    address(f).then((u) => {
      if (img.shows !== f.sha) return;
      img.className = ''; img.src = u; img.title = f.name + (phone ? '' : ': double-click to see it large');
      img.onerror = () => { img.onerror = null; say2(img, f.name + ' · can’t be shown'); img.shows = f.sha; };
    }, () => { if (img.shows === f.sha) say2(img, f.name + ' · not here yet'); });
  }

  function cross(label, fn) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'x'; b.textContent = '×'; b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', fn);
    return b;
  }
  function renderFiles() {
    const n = cur && notes.find((x) => x.id === cur.id);
    const all = (n && n.files) || [];
    learn(all);
    for (const img of ed.pictures()) if (img.file) drawPicture(img);
    const list = all.filter((f) => !isPicture(f));
    const mine = cur ? adding.filter((a) => a.id === cur.id && !a.img) : [];
    const key = JSON.stringify([cur && cur.id, list, mine, canAdd]);
    if (key === filesKey) return;
    filesKey = key;
    const focused = filesEl.contains(document.activeElement) ? document.activeElement.closest('li').dataset.sha : '';
    const els = list.map((f) => {
      const li = document.createElement('li'); li.dataset.sha = f.sha;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'file'; b.disabled = !f.here;
      const name = document.createElement('span'); name.className = 'n'; name.textContent = f.name;
      const sub = document.createElement('span'); sub.className = 'z';
      sub.textContent = f.here ? bytes(f.size) : f.pc != null ? 'Coming… ' + f.pc + '%' : 'Not here yet';
      b.title = f.name + (f.here ? '' : ': it comes when a computer that has it is connected');
      const ext = document.createElement('span'); ext.className = 'ext'; ext.textContent = ((/\.([a-z0-9]{1,5})$/i.exec(f.name) || [])[1] || 'file').toUpperCase();
      b.append(ext);
      b.addEventListener('click', () => saveCopy(f));
      if (f.here) b.title = f.name + ': save a copy';
      const words = document.createElement('span'); words.className = 'w'; words.append(name, sub);
      b.append(words);
      li.append(b, cross('Remove ' + f.name, () => removeFile(f)));
      return li;
    }).concat(mine.map((a) => {
      const li = document.createElement('li');
      const d = document.createElement('div'); d.className = 'file';
      const w = document.createElement('span'); w.className = 'w';
      const name = document.createElement('span'); name.className = 'n'; name.textContent = a.name;
      const sub = document.createElement('span'); sub.className = 'z'; sub.textContent = 'Adding… ' + a.pc + '%';
      w.append(name, sub); d.append(w); li.append(d);
      return li;
    }));
    filesEl.replaceChildren(...els);
    filesEl.hidden = !els.length;
    if (focused) { const li = els.find((x) => x.dataset.sha === focused); const b = li && li.querySelector('.file:not(:disabled)'); if (b) b.focus(); }
  }

  // {sha, name, size} as the note lists it now, from what the plugin answered
  const took = (m) => { notes.forEach((n) => { if (n.id === m.id) Object.assign(n, m); }); if (seen) seen.set(m.id, m.updatedAt); if (cur && cur.id === m.id) { cur.updatedAt = m.updatedAt; cur.byName = m.byName; } };

  let queue = Promise.resolve();
  function addFiles(list) {
    const files = [...list];
    if (!files.length || !cur) return;
    if (!canAdd) { say('Pictures and files need a newer TwinDesk on this computer.', 'bad'); return; }
    const id = cur.id;
    // Pictures: their places in the text first, in order, then their bytes.
    const all = files.map((file) => {
      const two = (n) => String(n).padStart(2, '0'), d = new Date();
      const name = file.name && file.name !== 'image.png' ? file.name
        : 'Picture ' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + '.' + two(d.getMinutes()) + '.' + two(d.getSeconds()) + '.png';
      const a = { id: id, name: name, pc: 0, file: file, img: null };
      if (isPicture({ name: name, size: file.size })) { a.img = ed.waiting(name); say2(a.img, 'Adding ' + name + '…'); }
      return a;
    });
    const pics = all.filter((a) => a.img);
    if (pics.length) {
      const f = document.createDocumentFragment();
      pics.forEach((a, i) => { if (i) f.append('\n'); f.append(a.img); });
      ed.insert(f);
    }
    adding.push(...all); renderFiles();
    queue = queue.then(async () => { for (const a of all) await addOne(a); });
  }
  async function addOne(a) {
    const { id, file, name } = a;
    let t = null;
    try {
      const u = await call('up', { name: name, size: file.size });
      t = u.t;
      for (let at = 0; at < file.size; at += u.piece) {
        const b = new Uint8Array(await file.slice(at, at + u.piece).arrayBuffer());
        await call('part', { t: t, at: at, b: phone ? pack(b) : b });
        a.pc = Math.floor(Math.min(file.size, at + u.piece) / file.size * 100); renderFiles();
      }
      await saveNow();
      const m = await call('attach', { id: id, t: t });
      t = null;
      took(m);
      learn(m.files);
      const f = m.files.find((x) => x.sha === m.added);
      if (a.img && f) { if (ed.settle(a.img, known.get(f.sha.slice(0, 16)))) await saveNow(); }
      else say(m.already ? '“' + name + '” is in this note already' : 'Added “' + name + '”', 'good');
    } catch (e) {
      if (t) call('cancel', { t: t }).catch(() => {});
      if (a.img) ed.drop(a.img);
      say('“' + name + '” wasn’t added: ' + (e && e.name === 'NotReadableError' || e && e.name === 'NotFoundError' ? 'it can’t be read (a folder?)' : msg(e)), 'bad');
    } finally {
      adding.splice(adding.indexOf(a), 1);
      render();
      catchUp().then(render);
    }
  }
  async function removeFile(f) {
    if (!cur) return;
    const id = cur.id;
    try {
      took(await call('detach', { id: id, sha: f.sha }));
      render();
      showToast('Removed “' + f.name + '” on every computer.', async () => {
        try { took(await call('attach', { id: id, file: { sha: f.sha, name: f.name, size: f.size } })); render(); say('Brought back “' + f.name + '”', 'good'); }
        catch (e) { say(msg(e), 'bad'); }
      });
    } catch (e) { say(msg(e), 'bad'); }
  }
  async function saveCopy(f) {
    if (!cur) return;
    if (phone) { say('Open it on one of your computers.'); return; }
    try { const r = await call('saveFile', { id: cur.id, sha: f.sha }); say('Saved to ' + r.file, 'good'); } catch (e) { say(msg(e), 'bad'); }
  }
  async function view(f) {
    try {
      $('viewImg').src = await address(f);
      $('viewImg').alt = f.name; $('viewName').textContent = f.name;
      viewing = f;
      viewer.showModal();
    } catch (e) { say(msg(e), 'bad'); }
  }
  $('viewClose').addEventListener('click', () => viewer.close());
  $('viewSave').addEventListener('click', () => { const f = viewing; viewer.close(); if (f) saveCopy(f); });
  viewer.addEventListener('click', (e) => { if (e.target === viewer) viewer.close(); });
  viewer.addEventListener('close', () => { viewing = null; $('viewImg').removeAttribute('src'); });

  $('attach').addEventListener('click', () => $('pick').click());
  $('pick').addEventListener('change', () => { addFiles($('pick').files); $('pick').value = ''; });
  // Cut and copied text keeps its pictures, for this note or another one; other apps get their names.
  const OWN = 'text/x-shared-notepad';
  const readable = (t) => t.replace(/!\[([^\]\n]*)\]\(td-file:[0-9a-f]{16}\)/g, (_, n) => '[' + n + ']');
  function toClip(e, cutIt) {
    if (!typing()) return;
    const [from, to] = ed.selection();
    if (from === to) return;
    e.preventDefault();
    const t = ed.cut(from, to);
    e.clipboardData.setData('text/plain', readable(t));
    e.clipboardData.setData(OWN, JSON.stringify({ t: t, files: [...picturesIn(t)].map((x) => known.get(x.slice(0, 16))) }));
    if (cutIt) ed.remove(from, to);
  }
  document.addEventListener('copy', (e) => toClip(e, false));
  document.addEventListener('cut', (e) => toClip(e, true));
  // Text that comes with a picture of itself (from a spreadsheet, say) is pasted as text.
  document.addEventListener('paste', (e) => {
    const d = e.clipboardData;
    if (!d || !cur || viewer.open || (!typing() && !d.files.length)) return;
    const plain = d.getData('text/plain'), own = d.getData(OWN);
    if (own && typing()) {
      e.preventDefault();
      let o = null;
      try { o = JSON.parse(own); } catch (x) { /* as text */ }
      if (o && typeof o.t === 'string') {
        learn((Array.isArray(o.files) ? o.files : []).filter((f) => f && typeof f.sha === 'string' && /^[0-9a-f]{64}$/.test(f.sha) && typeof f.name === 'string' && Number.isSafeInteger(f.size)));
        ed.insert(o.t);
      } else ed.insert(plain);
    } else if (d.files.length && !(plain && [...d.files].every((f) => f.type.startsWith('image/')))) {
      e.preventDefault();
      addFiles(d.files);
    } else if (typing()) {
      e.preventDefault();
      if (plain) ed.insert(plain);
    }
  });
  box.addEventListener('dblclick', (e) => { if (e.target.file) { e.preventDefault(); view(e.target.file); } });
  const withFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const endDrag = () => { dragging = 0; dropEl.hidden = true; };
  document.addEventListener('dragenter', (e) => { if (withFiles(e)) { dragging++; dropEl.hidden = !cur || !canAdd; } });
  document.addEventListener('dragleave', (e) => { if (withFiles(e) && --dragging <= 0) endDrag(); });
  document.addEventListener('dragover', (e) => { if (withFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = cur && canAdd ? 'copy' : 'none'; } });
  document.addEventListener('drop', (e) => { if (!withFiles(e)) return; e.preventDefault(); endDrag();
    if (cur && box.contains(e.target)) { box.focus({ preventScroll: true }); ed.caretAt(e.clientX, e.clientY); }
    addFiles(e.dataTransfer.files);
  });
  box.addEventListener('drop', (e) => { // text from another app
    const t = !withFiles(e) && e.dataTransfer && e.dataTransfer.getData('text/plain');
    if (withFiles(e)) return;
    e.preventDefault();
    if (t && cur) { box.focus({ preventScroll: true }); ed.caretAt(e.clientX, e.clientY); ed.insert(t); }
  });
  box.addEventListener('dragstart', (e) => e.preventDefault());

  // ---- keys anywhere on the page ----
  document.addEventListener('keydown', (e) => {
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    const k = (e.key || '').toLowerCase();
    if (mod && !e.shiftKey && k === 's') { e.preventDefault(); saveNow(); }
    else if (mod && !e.shiftKey && k === 'f') { if (cur) { e.preventDefault(); openFind(); } }
    else if (mod && e.shiftKey && k === 'f') { e.preventDefault(); searchIn.focus(); searchIn.select(); }
    else if (mod && e.shiftKey && k === 'n') { e.preventDefault(); newNote(); }
    else if (e.key === 'F3' && find.open) { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.addEventListener('pagehide', () => { saveNow(); });
  setInterval(() => { renderList(); renderMeta(); }, 30000); // "2 min ago" stays true

  // TwinDesk's own colours, and its background under this page. The system's light or dark, or TwinDesk's style: whichever it has now.
  async function theme() {
    if (phone) return; // the app said how it looks
    let d = null;
    try { d = await TwinDesk.call('theme'); } catch (_) { /* its own, then */ }
    if (!d || !d.vars || !d.vars['--text']) return;
    const r = document.documentElement, v = d.vars;
    const to = { '--fg': v['--text'], '--mut': v['--muted'], '--line': v['--line'], '--card': d.card, '--ctl': v['--control'], '--acc': v['--accent'], '--bad': v['--bad'], '--good': v['--good'], '--warn': v['--warn'] };
    for (const [k, x] of Object.entries(to)) if (x) r.style.setProperty(k, x);
    r.style.colorScheme = d.dark ? 'dark' : 'light';
    for (const [k, x] of Object.entries(d.as || {})) for (const [p, y] of Object.entries(x)) if (y) r.style.setProperty('--' + k + '-' + p, y); // a card, a button and a field as they come out there
    if (d.font) document.body.style.fontFamily = d.font;
    r.classList.add('dressed');
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { setTimeout(theme, 300); });
  window.addEventListener('focus', theme);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) theme(); });

  if (phone) { $('export').title = 'Share'; $('export').setAttribute('aria-label', 'Share'); box.dataset.hint = 'Start writing… it saves as you type and shows on your computers.'; $('pick').accept = 'image/*'; $('attach').title = 'Add pictures'; $('attach').setAttribute('aria-label', 'Add pictures'); $('viewSave').hidden = true; box.addEventListener('click', (e) => { if (e.target.nodeName === 'IMG' && e.target.file && !e.target.classList.contains('wait')) { const f = e.target.file; setTimeout(() => { const l = getSelection(); if (l.rangeCount) l.collapseToEnd(); box.blur(); view(f); }); } }); /* not left selected: a letter typed would replace it */ }
  applyPrefs();
  theme();
  TwinDesk.onState((s) => { onState(s); });
})();
