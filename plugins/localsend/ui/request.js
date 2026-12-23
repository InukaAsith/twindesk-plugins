// TwinDesk plugins. GPL-3.0, see LICENSE.
// Who wants to send what, with a tick at each file. Everything another device said is only ever text here. Decline has
// the focus, and Accept waits a moment: a key pressed for whatever was there before accepts nothing.
'use strict';

const $ = (id) => document.getElementById(id);
const accent = new URLSearchParams(location.search).get('accent') || '';
if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--accent', accent);
const human = (n) => { let i = 0; while (n >= 1024 && i < 5) { n /= 1024; i++; } return `${i && n < 10 ? n.toFixed(1) : Math.round(n)} ${['B', 'KB', 'MB', 'GB', 'TB', 'PB'][i]}`; };
const no = new Set();
let ask = null;
let early = true;

function sum() {
  const on = ask.files.filter((f) => !no.has(f.id));
  const more = ask.more ? ` and ${ask.more} more` : '';
  $('sum').textContent = `${on.length} of ${ask.files.length}${more}, ${human(ask.total - ask.files.filter((f) => no.has(f.id)).reduce((n, f) => n + f.size, 0))}`;
  $('yes').disabled = early || (!on.length && !ask.more);
}

async function press(op) {
  try { await TwinDesk.call(op, { id: ask.id, no: [...no] }); } catch (e) { $('error').textContent = e.message; }
}

TwinDesk.onState((s) => {
  if (ask || !s) return; // one window, one question
  ask = s;
  const n = s.files.length + s.more;
  $('title').textContent = `${s.who} wants to send ${n === 1 ? '1 file' : `${n} files`}`;
  $('from').textContent = [s.model, s.ip].filter(Boolean).join(', ');
  $('proof').textContent = s.proof;
  $('proof').hidden = !s.proof;
  $('proof').className = s.bad ? 'bad' : '';
  $('where').textContent = `Saved in ${s.folder}`;
  $('files').append(...s.files.map((f) => {
    const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input'), name = document.createElement('span'), size = document.createElement('small');
    if (!f.on) no.add(f.id);
    Object.assign(box, { type: 'checkbox', checked: f.on });
    box.addEventListener('change', () => { if (box.checked) no.delete(f.id); else no.add(f.id); sum(); });
    name.textContent = f.name;
    size.textContent = human(f.size);
    label.append(box, name, size);
    li.append(label);
    return li;
  }));
  sum();
  $('no').focus();
  setTimeout(() => { early = false; sum(); }, 600);
});
$('no').addEventListener('click', () => { if (ask) press('decline'); });
$('yes').addEventListener('click', () => { if (ask && !early) press('accept'); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && ask) press('decline'); });
