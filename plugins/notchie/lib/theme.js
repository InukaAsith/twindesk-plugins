// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Its settings page in TwinDesk's own clothes: it stands on TwinDesk's background, in the colours TwinDesk has now, whatever its
// style or theme. Only read, from the window the page is in.
'use strict';

const LOOKS = ['--text', '--muted', '--line', '--row-line', '--sheen', '--control', '--control-line', '--track-off', '--accent', '--accent-text', '--accent-soft', '--base', '--content', '--bad'];
// In TwinDesk's page: its variables, and a card, a side entry and a button as they come out there.
const read = (names) => {
  const root = document.documentElement, c = getComputedStyle(root), probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden';
  probe.innerHTML = '<div class="card"><button class="btn">x</button></div>';
  document.body.append(probe);
  const card = getComputedStyle(probe.firstChild), btn = getComputedStyle(probe.querySelector('.btn'));
  const out = {
    vars: Object.fromEntries(names.map((n) => [n, c.getPropertyValue(n).trim()])), font: getComputedStyle(document.body).fontFamily, dark: c.colorScheme === 'dark' || matchMedia('(prefers-color-scheme: dark)').matches,
    card: { background: card.background, border: card.border, radius: card.borderRadius, shadow: card.boxShadow }, btn: { background: btn.background, border: btn.border, radius: btn.borderRadius, color: btn.color, shadow: btn.boxShadow },
  };
  probe.remove();
  // What TwinDesk says until a page is there stands behind it, and would be seen through it.
  for (const e of document.querySelectorAll('.plugin-sheet > .hint')) if (e.offsetParent && !e.dataset.notchie) { e.dataset.notchie = '1'; e.style.visibility = 'hidden'; }
  return out;
};
// TwinDesk 4 says it itself (ctx.look); in TwinDesk 3 it is asked in the window the page is in.
const four = (d) => { const { card: c, btn: b } = d.as; return { ...d, card: { background: c.bg, border: c.border, radius: c.r, shadow: c.sh }, btn: { background: b.bg, border: b.border, radius: b.r, color: b.fg, shadow: b.sh } }; };
async function of(windows, ctx) {
  const { log } = ctx;
  if (ctx.look) return ctx.look().then((d) => (d ? four(d) : null), () => null);
  try {
    for (const w of windows) {
      const v = w.contentView && w.contentView.children.find((x) => x.webContents && /notchie\/ui\/settings\.html/.test(x.webContents.getURL()));
      if (!v) continue;
      const r = await w.webContents.executeJavaScript(`(${read})(${JSON.stringify(LOOKS)})`);
      v.setBackgroundColor('#00000000');
      return r;
    }
  } catch (e) { log(`theme: ${e.message}`); }
  return null;
}
// Off: TwinDesk says so there again.
const back = () => { for (const e of document.querySelectorAll('[data-notchie]')) { delete e.dataset.notchie; e.style.visibility = ''; } };
function leave(windows) { for (const w of windows) if (/app\.html/.test(w.webContents.getURL())) w.webContents.executeJavaScript(`(${back})()`).catch(() => {}); }
module.exports = { of, leave };
