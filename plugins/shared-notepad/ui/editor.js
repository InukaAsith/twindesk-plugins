// Shared notepad's editor: plain text with pictures in it. GPL-3.0, see LICENSE.
// The text is what's kept: a picture in it is ![name](td-file:<first 16 of its SHA-256>). On the page it's text and <img>
// elements, side by side in one box; line breaks are "\n" in the text. Places in it (selection, find) count a picture as
// one character. Undo is its own: the browser's would lose the pictures put in from here.
'use strict';

window.Editor = function Editor(box, { draw, changed }) {
  const MARK = /!\[([^\]\n]*)\]\(td-file:([0-9a-f]{16})\)/g;
  const PIC = '\uFFFC';
  let known = () => null; // the first 16 of a SHA-256 → the note's file, or nothing: then it's only text
  let past = [], at = -1, last = 0, composing = false;

  const isPic = (n) => n.nodeName === 'IMG';
  const mark = (f) => '![' + f.name.replace(/[[\]\n]/g, '') + '](td-file:' + f.sha.slice(0, 16) + ')';
  function picture(f) {
    const img = document.createElement('img');
    img.draggable = false;
    img.file = f;
    img.alt = f.name;
    draw(img);
    return img;
  }

  // ---- text → page, page → text ----
  function nodesOf(text) {
    const out = document.createDocumentFragment();
    let from = 0;
    for (const m of text.matchAll(MARK)) {
      const f = known(m[2]);
      if (!f) continue;
      if (m.index > from) out.append(text.slice(from, m.index));
      out.append(picture(f));
      from = m.index + m[0].length;
    }
    if (from < text.length) out.append(text.slice(from));
    return out;
  }
  // Its parts in order: {n: node, s: as a string, t: as kept}. A <br> at the very end only holds the last line open.
  function parts() {
    const out = [];
    const walk = (p) => {
      for (const n of p.childNodes) {
        if (n.nodeType === 3) { if (n.data) out.push({ n, s: n.data, t: n.data }); }
        else if (isPic(n)) out.push({ n, s: PIC, t: n.file && n.file.sha ? mark(n.file) : '' });
        else if (n.nodeName === 'BR') { if (n.nextSibling || p !== box) out.push({ n, s: '\n', t: '\n' }); }
        else walk(n);
      }
    };
    walk(box);
    return out;
  }
  const plain = () => parts().map((p) => p.s).join('');
  const value = () => parts().map((p) => p.t).join('');

  // The last line needs something after it, and nothing but text and pictures belongs here.
  function tidy() {
    if ([...box.childNodes].some((n) => n.nodeType !== 3 && !isPic(n) && n.nodeName !== 'BR')) {
      const [s, e] = selection();
      box.replaceChildren(nodesOf(value()));
      select(s, e);
    }
    for (const n of [...box.childNodes]) if (n.nodeName === 'BR' && n !== box.lastChild && n.end) n.remove();
    if (!box.lastChild || box.lastChild.nodeName !== 'BR') box.append(document.createElement('br'));
    box.lastChild.end = true;
    box.classList.toggle('blank', !parts().length);
  }

  // ---- places ----
  function place(off) { // → [node, offset]
    for (const p of parts()) {
      if (p.n.nodeType === 3 && off <= p.s.length) return [p.n, off];
      if (off === 0) return [p.n.parentNode, [...p.n.parentNode.childNodes].indexOf(p.n)];
      off -= p.s.length;
    }
    const end = box.lastChild && box.lastChild.nodeName === 'BR' ? box.childNodes.length - 1 : box.childNodes.length;
    return [box, end];
  }
  function count(node, off) {
    if (!box.contains(node)) return null;
    const r = document.createRange();
    r.setStart(box, 0);
    r.setEnd(node, off);
    let n = 0;
    for (const p of parts()) {
      if (p.n === node) return n + Math.min(off, p.s.length);
      if (r.comparePoint(p.n.parentNode, [...p.n.parentNode.childNodes].indexOf(p.n) + 1) > 0) break;
      n += p.s.length;
    }
    return n;
  }
  let kept = [0, 0]; // where it was when the focus went elsewhere
  function selection() {
    const s = document.getSelection();
    if (s.rangeCount) {
      const r = s.getRangeAt(0);
      const a = count(r.startContainer, r.startOffset), b = count(r.endContainer, r.endOffset);
      if (a != null && b != null) kept = [a, b];
    }
    return kept;
  }
  function range(s, e) {
    const r = document.createRange();
    r.setStart(...place(s));
    r.setEnd(...place(e));
    return r;
  }
  function select(s, e) {
    const n = plain().length;
    s = Math.min(s, n); e = Math.min(e == null ? s : e, n);
    kept = [s, e];
    const sel = document.getSelection();
    sel.removeAllRanges();
    sel.addRange(range(s, e));
  }
  function reveal(r) {
    let q = r.getClientRects()[0];
    if (!q) { // an empty line has none
      const mk = document.createElement('span');
      mk.textContent = '\u200b';
      const c = r.cloneRange(); c.collapse(true); c.insertNode(mk);
      q = mk.getBoundingClientRect();
      const p = mk.parentNode; mk.remove(); p.normalize();
    }
    const b = box.getBoundingClientRect();
    if (q.top < b.top + 8) box.scrollTop -= b.top + 24 - q.top;
    else if (q.bottom > b.bottom - 8) box.scrollTop += q.bottom - b.bottom + 24;
    return q;
  }

  // ---- changes ----
  function record(kind) {
    const [s, e] = selection();
    const now = Date.now(), t = value();
    if (at >= 0 && past[at].t === t) { past[at].s = s; past[at].e = e; return false; }
    past.length = at + 1;
    if (kind === 'type' && at > 0 && past[at].kind === 'type' && now - last < 900) past[at] = { t, s, e, kind };
    else { past.push({ t, s, e, kind }); at++; }
    last = now;
    for (let n = past.reduce((x, p) => x + p.t.length, 0); past.length > 2 && (past.length > 300 || n > 8e6);) { n -= past.shift().t.length; at--; }
    return true;
  }
  // Nothing kept changed (a picture still on its way in): nothing to save.
  function done(kind) { tidy(); if (record(kind)) changed(); }

  function insert(what, kind) {
    const [s, e] = selection();
    const r = range(s, e);
    r.deleteContents();
    const f = typeof what === 'string' ? nodesOf(what.replace(/\r\n?/g, '\n').replace(/\uFFFC/g, '')) : what;
    const n = [...f.childNodes].reduce((x, y) => x + (y.nodeType === 3 ? y.data.length : 1), 0);
    r.insertNode(f);
    box.normalize();
    tidy();
    select(s + n);
    reveal(document.getSelection().getRangeAt(0));
    done(kind || 'insert');
  }
  function step(d) {
    if (at + d < 0 || at + d >= past.length) return;
    at += d; last = 0;
    const p = past[at];
    const top = box.scrollTop;
    box.replaceChildren(nodesOf(p.t));
    tidy();
    select(p.s, p.e);
    box.scrollTop = top;
    reveal(document.getSelection().getRangeAt(0));
    changed();
  }

  box.addEventListener('beforeinput', (e) => {
    const t = e.inputType;
    if (t === 'historyUndo' || t === 'historyRedo') { e.preventDefault(); step(t === 'historyUndo' ? -1 : 1); return; }
    if (composing || /^(insertText|insertCompositionText|insertFromComposition|insertReplacementText|delete)/.test(t)) return;
    e.preventDefault();
    if (t === 'insertParagraph' || t === 'insertLineBreak') insert('\n');
  });
  box.addEventListener('compositionstart', () => { composing = true; });
  box.addEventListener('compositionend', () => { composing = false; done('type'); });
  box.addEventListener('input', (e) => { if (!composing) done(/^delete/.test(e.inputType) ? 'delete' : 'type'); });
  box.addEventListener('keydown', (e) => {
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = (e.key || '').toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); step(e.shiftKey ? 1 : -1); }
    else if (mod && !e.shiftKey && k === 'y') { e.preventDefault(); step(1); }
  });
  // A picture clicked is selected (Delete takes it away).
  box.addEventListener('click', (e) => {
    if (!isPic(e.target)) return;
    const n = count(e.target.parentNode, [...e.target.parentNode.childNodes].indexOf(e.target));
    select(n, n + 1);
  });
  document.addEventListener('selectionchange', () => {
    const [s, e] = selection();
    let n = 0;
    const on = document.activeElement === box;
    for (const p of parts()) { if (isPic(p.n)) p.n.classList.toggle('sel', on && s <= n && e > n); n += p.s.length; }
  });

  return {
    box, plain, range, reveal, insert, select, selection, mark,
    get value() { return value(); },
    // Another note, or this one as changed elsewhere: undo starts again from here.
    set(text, find) {
      known = find;
      box.replaceChildren(nodesOf(text));
      tidy();
      past = []; at = -1; kept = [0, 0];
      record('set');
    },
    // A change made by the page (Clear, and its Undo): one step back undoes it.
    replace(text) { box.replaceChildren(nodesOf(text)); tidy(); select(0); done('insert'); },
    // The text of the selection as kept, with its pictures' markers.
    cut(s, e) {
      let n = 0, out = '';
      for (const p of parts()) {
        const a = Math.max(0, s - n), b = Math.min(p.s.length, e - n);
        if (b > a) out += p.n.nodeType === 3 ? p.s.slice(a, b) : p.t;
        n += p.s.length;
      }
      return out;
    },
    remove(s, e) { range(s, e).deleteContents(); box.normalize(); tidy(); select(s); done('delete'); },
    pictures: () => [...box.querySelectorAll('img')],
    // An <img> that stood for a picture on its way in is that picture now (still there: true).
    settle(img, f) { if (!box.contains(img)) return false; img.file = f; img.alt = f.name; draw(img); if (record('insert')) changed(); return true; },
    drop(img) { if (box.contains(img)) { const [s, e] = selection(); img.remove(); box.normalize(); tidy(); select(s, e); } },
    waiting(name) { const img = document.createElement('img'); img.draggable = false; img.alt = name; return img; },
    caretAt(x, y) { const r = document.caretRangeFromPoint(x, y); if (r && box.contains(r.startContainer)) { const n = count(r.startContainer, r.startOffset); select(n); } else select(plain().length); },
  };
};
