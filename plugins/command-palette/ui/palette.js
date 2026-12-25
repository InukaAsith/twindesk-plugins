// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// The palette's window. It holds the entries only while it is open: 'clear' empties it. It draws one of four things: the
// results, what can be done with one entry (Tab), one thing an entry asks for, or the question before something is sent.
// All text is put in as text. main.js runs things; here is only which one, and what was answered.
'use strict';

(() => {
  const S = window.PaletteSearch;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const ICONS = {
    action: 'M13 3 5 13.5h6L10 21l8-10.5h-6z', phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM10.5 18h3',
    computer: 'M4.5 4.5h15A1.5 1.5 0 0 1 21 6v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15V6a1.5 1.5 0 0 1 1.5-1.5zM8.5 20h7M12 16.5V20',
    send: 'M4 12 20 4l-5 16-3.5-6.5zM11.5 13.5 20 4', layout: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', page: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16',
    setting: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zM9 13.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z',
    person: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4.5 20.5c.8-3.7 3.800-5.500 7.500-5.500s6.700 1.800 7.500 5.500', app: 'M6.500 4h11A2.500 2.500 0 0 1 20 6.500v11a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 17.500v-11A2.500 2.500 0 0 1 6.500 4zM9 12h6M12 9v6',
    bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4', clip: 'M8 5H6v16h12V5h-2M9 3h6v4H9z', sum: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
    more: 'M9 6l6 6-6 6', back: 'M15 6l-6 6 6 6', pin: 'M12 3l2.700 5.700 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.800z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', power: 'M12 3v9M7 6.300a8 8 0 1 0 10 0', folder: 'M3 6h6.500l2 2.500H21V19H3z',
  };
  const icon = (name, cls) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
    p.setAttribute('d', ICONS[name] || ICONS.action);
    s.append(p);
    return s;
  };

  let n = 0; // which opening this is
  let mac = false;
  let all = new Map(); // i → entry
  let list = [];
  let failed = [];
  let early = []; // what came before the opening it belongs to
  let view = { is: 'find' }; // find | more {e} | step {e, op, vals, step} | ask {e, op, vals, token}
  let back = []; // the views behind it, with what was typed
  let rows = []; // what is listed: {fn, more, e}
  let at = 0;
  let busy = false;
  let typed = false; // main.js was told that something is typed: it then asks the phone for the contacts
  let note = null; // {text, bad}

  // ---- drawing ----

  const input = () => (view.is === 'step' && view.step.multiline ? $('long') : $('q'));

  function item(r, i) {
    const x = el('div', `item${r.off ? ' off' : ''}${r.danger ? ' danger' : ''}`);
    x.id = `r${i}`;
    x.setAttribute('role', 'option');
    const text = el('div', 'text');
    text.append(el('div', 'name', r.t));
    if (r.s) text.append(el('div', 'sub', r.s));
    x.append(icon(r.ic), text);
    if (r.v) x.append(el('span', 'value', r.v));
    if (r.fav) x.append(icon('pin', 'pin'));
    if (r.g) x.append(el('span', 'side', r.g));
    if (i < 9) x.append(el('kbd', '', String(i + 1)));
    x.onmousemove = (e) => { if ((e.movementX || e.movementY) && at !== i) { at = i; mark(false); } };
    x.onclick = () => { at = i; mark(false); go(i); };
    x.oncontextmenu = () => { at = i; mark(false); more(); };
    return x;
  }

  function mark(scroll = true) {
    const items = $('list').querySelectorAll('.item');
    items.forEach((x, i) => x.setAttribute('aria-selected', String(i === at)));
    if (items[at]) {
      input().setAttribute('aria-activedescendant', `r${at}`);
      if (scroll) { if (at === 0) $('list').scrollTop = 0; else items[at].scrollIntoView({ block: 'nearest' }); }
    } else input().removeAttribute('aria-activedescendant');
  }

  const ofEntry = (e) => ({ ...e, e, fn: () => run(e, 0) });

  // The rows for now, by section.
  function sections() {
    const typed = $('q').value;
    if (view.is === 'find') {
      if (!typed.trim()) return S.home(list).map((x) => ({ title: x.title, items: x.items.map(ofEntry) }));
      const sum = window.PaletteCalc.sum(typed);
      const last = S.recent(typed);
      let found = S.find(list, typed).map(ofEntry);
      if (last) {
        const toks = last.rest.split(' ').filter(Boolean);
        const files = list.filter((e) => e.what === last.what && toks.every((t) => e.a.includes(t))).sort((x, y) => y.when - x.when).map(ofEntry);
        const rest = found.filter((r) => r.e.kind !== 'file');
        found = last.many ? [...files, ...rest] : [...rest, ...files];
      }
      const set = /^(?:set )?(vol|volume|brightness)(?: to)? (\d{1,3}) ?%?$/i.exec(typed.trim());
      const to = set && Number(set[2]) <= 100 && list.find((e) => e.level === (set[1].toLowerCase() === 'brightness' ? 'brightness' : 'volume'));
      if (to) found.unshift({ ...to, e: to, t: `${to.t}: ${Number(set[2])}%`, fn: () => run(to, 0, { level: String(Number(set[2])), ...(to.level === 'brightness' ? { display: '' } : {}) }) });
      if (sum) found.unshift({ t: sum, s: 'Enter copies it', g: 'Sum', ic: 'sum', fn: () => ask('copy', { text: sum }) });
      return [{ items: found }];
    }
    if (view.is === 'more') {
      const { e } = view;
      const items = e.ops.map((o, i) => ({ t: o.label, ic: i ? 'more' : e.ic, danger: o.danger, fn: () => run(e, i) }));
      if (e.keep) items.push({ t: e.fav ? 'Unpin' : 'Pin to the top', ic: 'pin', fn: () => change(e, 'pin', { on: !e.fav }, e.fav ? 'Not pinned any more' : 'Pinned') });
      if (e.n) items.push({ t: 'Forget that it was used', ic: 'more', fn: () => change(e, 'forget', {}, 'Forgotten') });
      return [{ items: narrow(items, typed) }];
    }
    const { step } = view;
    const files = { t: 'Choose files…', ic: 'file', fn: pick };
    if (step.type === 'choice') return [{ items: narrow(step.options.map((o) => ({ t: o.label, ic: 'more', fn: () => answer(o.value) })), typed) }];
    if (step.type === 'paths') return [{ items: [files] }];
    if (step.type === 'path') return [{ items: [...(typed.trim() ? [{ t: 'Use this path', s: typed, ic: 'more', fn: () => answer(typed) }] : []), { ...files, t: 'Choose a file…' }] }];
    return [];
  }
  const narrow = (items, q) => { const toks = S.fold(q).split(' ').filter(Boolean); return toks.length ? items.filter((x) => { const a = ` ${S.fold(x.t)}`; return toks.every((t) => a.includes(t)); }) : items; };

  function draw(keep) {
    const was = keep && rows[at] && rows[at].e;
    const asking = view.is === 'ask';
    const secs = asking ? [] : sections().map((s) => ({ ...s, items: s.items.slice(0, 200) }));
    rows = secs.flatMap((s) => s.items);
    at = Math.max(0, was ? rows.findIndex((r) => r.e && r.e.i === was.i) : 0);
    let i = 0;
    $('list').replaceChildren(...secs.flatMap((s) => {
      const head = s.title ? [Object.assign(el('div', 'title', s.title), { role: 'presentation' })] : [];
      return [...head, ...s.items.map((r) => item(r, i++))];
    }));
    $('list').hidden = !rows.length;
    $('ask').hidden = !asking;
    const typed = $('q').value.trim();
    const { kinds, q } = S.split(typed);
    const missing = view.is === 'find' ? failed.filter((f) => !kinds || f.kinds.some((k) => kinds.includes(k))).map((f) => `${f.label}: ${f.why}`) : [];
    let empty = '';
    if (!rows.length && !asking) {
      if (view.is === 'find') empty = !typed ? 'Type to find something.\nWhat you use shows here next time.' : [q || !missing.length ? 'Nothing found' : '', ...missing].filter(Boolean).join('\n');
      else if (view.step && ['text', 'number', 'keys'].includes(view.step.type)) empty = [view.step.type === 'keys' ? 'Press the keys now' : view.step.hint, view.step.multiline ? 'Shift+Enter for a new line' : ''].filter(Boolean).join('\n');
      else empty = 'Nothing found';
    }
    $('empty').hidden = !!rows.length || asking;
    $('empty').textContent = empty;
    const says = note || (kinds && !q && missing.length && rows.length ? { text: missing.join('  ') } : null);
    $('note').hidden = !says;
    $('note').className = says && says.bad ? 'bad' : '';
    $('note').textContent = says ? says.text : '';
    $('count').textContent = view.is === 'find' && typed ? (rows.length === 1 ? '1 result' : `${rows.length} results`) : '';
    mark();
    foot();
  }

  function foot() {
    const keys = (parts) => parts.flatMap(([k, what]) => [el('kbd', '', k), document.createTextNode(what)]);
    const find = view.is === 'find';
    $('hint').replaceChildren(...(find ? keys([['>', 'actions'], ['@', 'people'], ['#', 'settings'], ['/', 'apps'], ['?', 'files'], [';', 'copies'], ['!', 'notifications']]) : []));
    $('keys').replaceChildren(...keys(view.is === 'ask' ? [['Esc', 'back']] : [['Enter', find ? 'run' : 'go on'], ...(find && rows[at] && rows[at].e ? [['Tab', 'more']] : []), ['Esc', back.length ? 'back' : 'close']]));
  }

  // What the header says, and which field has the focus.
  function set(next, text = '') {
    view = next;
    const find = view.is === 'find';
    $('back').hidden = find;
    $('where').hidden = find;
    $('where').textContent = find ? '' : view.e.t;
    const long = view.is === 'step' && view.step.multiline;
    $('q').hidden = view.is === 'ask' || long;
    $('long').hidden = !long;
    const label = find ? 'Find an app, file, action, contact or setting' : view.is === 'more' ? 'What to do' : view.is === 'step' ? view.step.label : '';
    for (const x of [$('q'), $('long')]) { x.placeholder = label; x.setAttribute('aria-label', label); x.value = ''; }
    $('q').readOnly = view.is === 'step' && ['keys', 'paths'].includes(view.step.type);
    if (view.is === 'ask') {
      $('ask-title').textContent = view.ask.title;
      $('ask-text').textContent = view.ask.text;
      $('ask-text').hidden = !view.ask.text;
      $('yes').textContent = view.ask.yes;
      $('yes').className = view.ask.danger ? 'danger' : '';
      view.since = performance.now();
    } else input().value = text;
    draw();
    (view.is === 'ask' ? (view.ask.danger ? $('no') : $('yes')) : input()).focus();
    if (view.is === 'step' && text) input().select();
  }
  function enter(next, text) { back.push({ view, text: input().value, at }); set(next, text); }
  function leave() {
    note = null;
    const b = back.pop();
    if (!b) return hide();
    set(b.view, b.text);
    at = Math.min(b.at, Math.max(0, rows.length - 1));
    return mark();
  }
  const top = (text) => { back = []; set({ is: 'find' }, text); };

  function wipe() {
    n = 0; all = new Map(); list = []; failed = []; early = []; back = []; note = null; busy = false; typed = false;
    set({ is: 'find' });
    $('list').replaceChildren(); rows = [];
    for (const x of ['where', 'ask-title', 'ask-text', 'empty', 'note', 'count']) $(x).textContent = '';
  }
  function hide() { wipe(); TwinDesk.call('hide').catch(() => {}); }

  // ---- running ----

  async function ask(op, args) {
    if (busy) return null;
    busy = true;
    const mine = n;
    try { const r = await TwinDesk.call(op, { n, ...args }); return n === mine ? r : null; } catch (e) {
      if (n === mine) { if (view.is === 'ask') leave(); note = { text: String((e && e.message) || e), bad: true }; draw(true); } // what was written is still there
      return null;
    } finally { if (n === mine) busy = false; }
  }

  function put(e) { const x = S.prep(e); if (all.has(x.i)) list[list.findIndex((y) => y.i === x.i)] = x; else list.push(x); all.set(x.i, x); }

  // Entry e's op, with what is known so far: the next thing it needs, a question, or done.
  async function run(e, op, vals = {}, token) {
    note = null;
    const r = await ask('next', { i: e.i, op, vals, token });
    if (!r || r.done) return;
    const base = (back[0] || { text: $('q').value }).text;
    if (r.stay) { put(r.entry); note = { text: r.note }; top(base); at = Math.max(0, rows.findIndex((x) => x.e && x.e.i === e.i)); mark(); return; }
    if (r.ask) return void enter({ is: 'ask', e, op, vals: r.vals, token: r.token, ask: r.ask });
    note = r.error ? { text: r.error, bad: true } : null;
    if (view.is === 'step' && view.step.key === r.step.key) return void draw();
    enter({ is: 'step', e, op, vals: r.vals, step: r.step }, r.step.value);
    if (r.step.type === 'paths') pick();
  }
  const answer = (v) => run(view.e, view.op, { ...view.vals, [view.step.key]: v });
  async function change(e, op, args, says) {
    const r = await ask(op, { i: e.i, ...args });
    if (!r) return;
    put(r);
    const text = back.length ? back[0].text : '';
    note = { text: says };
    top(text);
  }
  async function pick() { const r = await ask('pick', {}); if (r) answer(r.pick); else input().focus(); }

  function go(i) { const r = rows[i]; if (r && !busy) r.fn(); }
  function more() { const r = rows[at]; if (view.is === 'find' && r && r.e) { note = null; enter({ is: 'more', e: r.e }); } }
  function submit() {
    if (view.is === 'step' && ['text', 'number'].includes(view.step.type)) answer(input().value); else go(at);
  }
  // Not the Enter that is still down from before, and not one meant for the text just written.
  $('yes').onclick = () => { if (view.is === 'ask' && performance.now() - view.since > 400) { const v = view; run(v.e, v.op, v.vals, v.token); } };
  $('no').onclick = leave;
  $('back').append(icon('back'));
  $('back').onclick = leave;

  // ---- keys ----

  for (const x of [$('q'), $('long')]) x.addEventListener('input', () => {
    const { kinds } = S.split($('q').value);
    if (!typed && view.is === 'find' && $('q').value.trim() && (!kinds || kinds.includes('person') || kinds.includes('program'))) { typed = true; TwinDesk.call('typed', { n }).catch(() => {}); }
    if (view.is === 'find') files();
    if (note) note = null;
    if (view.is !== 'step' || !['text', 'number'].includes(view.step.type)) draw(); else $('note').hidden = true;
  });

  // Files are looked for once the typing rests. On a Mac only after "?": the first look there makes macOS ask whether
  // TwinDesk may see the folders.
  let wait = 0;
  function files() {
    clearTimeout(wait);
    const { kinds, q } = S.split($('q').value);
    const last = S.recent($('q').value);
    if (last); else if (kinds ? !kinds.includes('file') || q.length < 2 : mac || q.length < 3) return;
    const mine = n;
    wait = setTimeout(() => { if (n === mine && n) TwinDesk.call('files', last ? { n, q: last.rest, what: last.what } : { n, q }).catch(() => {}); }, 150);
  }

  const NAMED = { Control: 1, Alt: 1, Shift: 1, Meta: 1 };
  addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const stop = () => e.preventDefault();
    if (view.is === 'step' && view.step.type === 'keys' && !(e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey)) {
      stop();
      if (e.repeat || NAMED[e.key] || !/^[A-Za-z0-9]{1,32}$/.test(e.code)) return;
      answer([e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', e.code].filter(Boolean).join('+'));
      return;
    }
    if (e.key === 'Escape') { stop(); if (!e.repeat) leave(); return; }
    if (view.is === 'ask') {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { stop(); (document.activeElement === $('yes') ? $('no') : $('yes')).focus(); }
      if (e.key === 'Enter' && e.repeat) stop();
      return;
    }
    const cmd = mac ? e.metaKey : e.ctrlKey;
    document.body.classList.toggle('numbers', cmd);
    if (cmd && !e.altKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) { stop(); if (!e.repeat) go(Number(e.code.slice(5)) - 1); return; }
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step && !(view.is === 'step' && view.step.multiline)) {
      stop();
      if (!rows.length) return;
      at = Math.abs(step) === 1 ? (at + step + rows.length) % rows.length : Math.min(rows.length - 1, Math.max(0, at + step));
      mark();
      foot();
    } else if (e.key === 'Enter' && !(e.shiftKey && view.is === 'step' && view.step.multiline)) { stop(); if (!e.repeat) submit(); } else if (e.key === 'Tab') { if (!e.shiftKey && view.is === 'find') { stop(); more(); } else if (view.is !== 'find') { stop(); if (e.shiftKey) leave(); } else stop(); } else if (e.key === 'Backspace' && back.length && !input().value && !e.repeat) { stop(); leave(); }
  });
  addEventListener('keyup', (e) => { if (e.key === 'Control' || e.key === 'Meta') document.body.classList.remove('numbers'); });
  addEventListener('blur', () => document.body.classList.remove('numbers'));
  addEventListener('contextmenu', (e) => { if (e.target !== $('q') && e.target !== $('long')) e.preventDefault(); });

  // ---- from main.js ----

  function take(m) {
    if (!m) return;
    if (m.do === 'clear') return void wipe();
    const held = early;
    if (m.do === 'open') {
      wipe();
      n = m.n;
      const root = document.documentElement;
      root.classList.toggle('glass', m.look.style === 'glass');
      const accent = /^#[0-9a-f]{6}$/i.test(m.look.accent) ? m.look.accent : new URLSearchParams(location.search).get('accent');
      if (/^#[0-9a-f]{6}$/i.test(accent || '')) root.style.setProperty('--accent', accent); else root.style.removeProperty('--accent');
      mac = m.look.os === 'mac';
    } else if (m.n !== n) { early.push(m); return; }
    for (const e of m.entries) put(e);
    failed = m.failed;
    if (m.do === 'open') { for (const x of held) if (x.n === n) take(x); set({ is: 'find' }); } else if (view.is === 'find') draw(at > 0 || !!$('q').value);
  }
  TwinDesk.onMessage(take);
  TwinDesk.call('ready').then(take, () => {});
})();
