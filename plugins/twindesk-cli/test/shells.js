// TwinDesk plugins. GPL-3.0, see LICENSE.
// The command's own file from cmd and PowerShell, with awkward words, and the completions. Prints how long status takes
// and its memory. node test/shells.js   (with TWINDESK_TEST_EXE an Electron: as in TwinDesk)
'use strict';

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const T = require('./lib.js');

const median = (l) => Math.round(l.sort((a, b) => a - b)[l.length >> 1]);
async function measure(p, what) {
  const all = [];
  for (let i = 0; i < 9; i++) { const r = await T.run(p, ['status']); assert.strictEqual(r.code, 0, r.err); all.push(r.ms); }
  const f = path.join(p.user, 'mem.js');
  fs.writeFileSync(f, `process.on('exit', () => console.error('MB ' + Math.round(process.resourceUsage().maxRSS / 1024))); process.argv.splice(2, 9, 'status'); require(${JSON.stringify(path.join(p.plugin, 'cli', 'twindesk.js'))});`);
  const m = await new Promise((resolve) => { let e = ''; const c = require('child_process').spawn(T.EXE, [f], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); c.stderr.on('data', (d) => { e += d; }); c.on('close', () => resolve(/MB (\d+)/.exec(e)[1])); });
  console.log(`status, ${what}: ${median(all)} ms (${Math.round(all[0])} to ${Math.round(all[8])}), ${m} MB at most`);
}

(async () => {
  const { next, script } = require('../cli/completion.js');
  const api = { call: async (n) => ({ devices: [{ id: 'aa', name: 'Work PC' }, { id: 'bb', name: 'bad\u001bname' }], list: [{ path: 'kvm.linked', type: 'switch' }] })[n], close() {} };
  const c = (...w) => next(w, async () => api);
  assert.deepStrictEqual([await c('lay'), await c('kvm', 'to', ''), await c('mouse', 'sharing', '+'), await c('status', '--j'), await c('nope', '')], [['layout'], ['Work PC'], ['on', 'off'], ['--json'], []]);
  for (const s of ['bash', 'zsh', 'fish', 'powershell']) assert.ok(script(s).includes('__complete'));
  const bash = spawnSync('bash', ['-n'], { input: script('bash'), encoding: 'utf8' });
  if (!bash.error) assert.strictEqual(bash.status, 0, bash.stderr);

  const p = T.profile("it's 100% a & b"); // the folder's own name is awkward too
  T.left(p);
  p.put('settings.json', {}); p.put('device.json', { id: 'me' }); p.put('multi.json', { on: true, layout: { rev: 1, by: 'me', cells: { me: { x: 0, y: 0 } } } });
  await measure(p, 'TwinDesk not running');
  if (process.platform === 'win32') {
    const shim = T.added(p).shim, names = () => Object.keys(JSON.parse(fs.readFileSync(path.join(p.dir, 'layouts.json'), 'utf8')));
    const env = { ...process.env, PATH: `${path.dirname(shim)};${process.env.PATH}`, PATHEXT: '.COM;.EXE;.BAT;.CMD' };
    delete env.Path;
    const bat = path.join(p.user, 't.cmd'); // cmd reads the line itself, as typed
    fs.writeFileSync(bat, '@echo off\r\ncall twindesk layout save "a b & c | d"\r\ncall twindesk layout save "bang! (x)"\r\ncall twindesk nope\r\nexit /b %ERRORLEVEL%\r\n');
    const r = spawnSync('cmd.exe', ['/d', '/c', '.\\t.cmd'], { cwd: p.user, env, encoding: 'utf8' });
    assert.strictEqual(r.status, 2, r.stderr);
    assert.deepStrictEqual(names(), ['a b & c | d', 'bang! (x)']);
    const ps = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "twindesk layout save 'p s $x; y'; twindesk completion powershell | Out-String | Invoke-Expression; (TabExpansion2 'twindesk layo' 13).CompletionMatches.CompletionText; twindesk nope 2>$null; exit $LASTEXITCODE"], { env, encoding: 'utf8' });
    assert.strictEqual(ps.status, 2, ps.stderr);
    assert.ok(names().includes('p s $x; y') && /^layout\r?$/m.test(ps.stdout), ps.stdout + ps.stderr);
  }
  const q = T.profile('time');
  T.added(q);
  T.app(q, { system: 'win', state: {} });
  await T.listening(q);
  await measure(q, 'TwinDesk running');
  console.log('shells: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
