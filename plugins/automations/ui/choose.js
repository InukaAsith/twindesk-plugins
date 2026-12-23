// TwinDesk plugins. GPL-3.0, see LICENSE.
// "Choose from a list": the question and a button for each choice. Arrows move, Escape closes.
'use strict';

const accent = new URLSearchParams(location.search).get('accent') || '';
if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--accent', accent);
const box = document.getElementById('options');

TwinDesk.onMessage((m) => {
  document.getElementById('title').textContent = m.title;
  box.replaceChildren(...m.options.map((text, i) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = text;
    b.onclick = () => TwinDesk.send({ pick: i });
    return b;
  }));
  box.firstChild.focus();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') TwinDesk.close();
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...box.children];
  if (by && all.length) { e.preventDefault(); all[(all.indexOf(document.activeElement) + by + all.length) % all.length].focus(); }
});
