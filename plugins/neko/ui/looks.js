// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// Neko's look picker: every sheet of the plugin as a button with the cat sitting, grouped, with a search.
'use strict';
(function () {
  const list = document.getElementById('list');
  const q = document.getElementById('q');
  const now = document.getElementById('now');
  const err = document.getElementById('err');
  let groups = [];
  let current = '';
  const buttons = new Map();

  function b64ToBytes(s) {
    const bin = atob(s);
    const out = new Uint8ClampedArray(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function draw(canvas, thumb) {
    if (!thumb) return;
    canvas.width = thumb.w;
    canvas.height = thumb.h;
    const g = canvas.getContext('2d');
    g.putImageData(new ImageData(b64ToBytes(thumb.rgba), thumb.w, thumb.h), 0, 0);
  }

  function showErr(text) {
    err.textContent = text || '';
    err.hidden = !text;
  }

  function mark() {
    let label = '';
    for (const [id, b] of buttons) {
      const on = id === current;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) label = b.dataset.label;
    }
    now.textContent = label ? 'Shown now: ' + label : '';
  }

  async function pick(id) {
    showErr('');
    const before = current;
    current = id;
    mark();
    try {
      await TwinDesk.call('pick', { skin: id });
    } catch (e) {
      current = before;
      mark();
      showErr('That look couldn’t be picked: ' + ((e && e.message) || e));
    }
  }

  function render() {
    const term = q.value.trim().toLowerCase();
    list.textContent = '';
    buttons.clear();
    let shown = 0;
    for (const grp of groups) {
      const items = grp.items.filter((it) => !term || it.label.toLowerCase().includes(term) || grp.name.toLowerCase().includes(term));
      if (!items.length) continue;
      const h = document.createElement('h3');
      h.textContent = grp.name + ' (' + items.length + ')';
      const grid = document.createElement('div');
      grid.className = 'grid';
      grid.setAttribute('role', 'group');
      grid.setAttribute('aria-label', grp.name);
      for (const it of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'look';
        b.dataset.label = it.label;
        b.title = it.label + (it.license ? ' · ' + it.license : '');
        const c = document.createElement('canvas');
        c.setAttribute('aria-hidden', 'true');
        draw(c, it.thumb);
        const s = document.createElement('span');
        s.textContent = it.label;
        b.append(c, s);
        b.addEventListener('click', () => pick(it.id));
        buttons.set(it.id, b);
        grid.appendChild(b);
        shown += 1;
      }
      list.append(h, grid);
    }
    if (!shown) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'No look is called that.';
      list.appendChild(p);
    }
    mark();
  }

  q.addEventListener('input', render);

  TwinDesk.onState((s) => {
    if (s && typeof s.skin === 'string' && s.skin !== current) {
      current = s.skin;
      mark();
    }
  });

  TwinDesk.call('looks').then((r) => {
    groups = (r && r.groups) || [];
    if (r && typeof r.current === 'string') current = r.current;
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    q.placeholder = 'Search the ' + total + ' looks';
    render();
  }, (e) => {
    list.textContent = '';
    showErr('The looks couldn’t be loaded: ' + ((e && e.message) || e));
  });
})();
