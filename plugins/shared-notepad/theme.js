// Shared notepad. GPL-3.0, see LICENSE.
// The page in TwinDesk's own look: it stands on TwinDesk's background, in the colours TwinDesk has now, whatever its style or theme.
// Only read: TwinDesk 4 says how it looks (ctx.look); TwinDesk 3 is asked in the window the page is in. Where that can't be read, the page keeps its own light and dark, as the system.
'use strict';

const NAMES = ['--text', '--muted', '--line', '--control', '--accent', '--accent-text', '--content', '--bad', '--good', '--warn'];
const read = (names) => {
  // TwinDesk's own “Starting…” lies under a plugin's page: this page is see-through, so it goes once the page is there.
  for (const x of document.querySelectorAll('.plugin-sheet > .hint')) if (x.offsetParent) x.style.visibility = 'hidden';
  const c = getComputedStyle(document.documentElement), probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden';
  probe.innerHTML = '<div class="card"></div><button class="btn">x</button><button class="btn primary">x</button><select><option>x</option></select><input type="search">';
  document.body.append(probe);
  const [card, btn, main, sel, field] = [...probe.children].map((x) => getComputedStyle(x)), opt = getComputedStyle(probe.querySelector('option'));
  const box = (x) => ({ bg: x.background, border: x.border, r: x.borderRadius, sh: x.boxShadow, fg: x.color });
  const out = { vars: Object.fromEntries(names.map((n) => [n, c.getPropertyValue(n).trim()])), font: getComputedStyle(document.body).fontFamily, dark: c.colorScheme === 'dark' || (c.colorScheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches), card: card.backgroundColor, as: { card: box(card), btn: box(btn), main: box(main), sel: box(sel), field: box(field), opt: { bg: opt.backgroundColor, fg: opt.color } } };
  probe.remove();
  return out;
};
async function of(ctx) {
  if (ctx.look) return ctx.look().catch(() => null);
  const { log } = ctx;
  let windows = [];
  try { windows = require('electron').BrowserWindow.getAllWindows(); } catch (_) { return null; } // a test without windows
  try {
    for (const w of windows) {
      if (w.isDestroyed()) continue;
      const v = w.contentView && w.contentView.children.find((x) => x.webContents && /shared-notepad\/ui\/index\.html/.test(x.webContents.getURL()));
      if (!v) continue;
      const r = await w.webContents.executeJavaScript(`(${read})(${JSON.stringify(NAMES)})`);
      v.setBackgroundColor('#00000000');
      return r;
    }
  } catch (e) { log(`theme: ${e.message}`); }
  return null;
}
module.exports = { of };
