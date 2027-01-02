// TwinDesk plugins. GPL-3.0, see LICENSE.
// The PATH edit on a made-up registry, never this computer's; the command's file in temp folders. node test/install.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const I = require('../install.js');
const { TMP, HERE } = require('./lib.js');

const tmp = fs.mkdtempSync(path.join(TMP, 'td-cli-install-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const env = { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', APPDATA: 'C:\\Users\\me\\AppData\\Roaming', USERPROFILE: 'C:\\Users\\me' };
const D = 'C:\\Users\\me\\AppData\\Roaming\\MacShare\\plugin-data\\twindesk-cli\\bin';

// ---- the text of PATH ----
for (const v of ['', 'C:\\a', 'C:\\a;', 'C:\\a;;C:\\b', '%USERPROFILE%\\bin;C:\\x y;"C:\\semi;colon";', ';C:\\a', ' C:\\sp ;C:\\é日本']) {
  const w = I.withEntry(v, D, env);
  assert.ok(w.startsWith(v) && I.holds(w, D, env), 'only added to');
  assert.strictEqual(I.withEntry(w, D, env), w, 'once');
  assert.strictEqual(I.withoutEntry(w, D, env), v.endsWith(';') && v !== '' ? v.slice(0, -1) : v, `back as it was: ${v}`);
}
assert.strictEqual(I.withoutEntry(`${D};C:\\a`, D, env), 'C:\\a');
assert.strictEqual(I.withoutEntry(`C:\\a;"${D.toUpperCase()}\\";C:\\b`, D, env), 'C:\\a;C:\\b');
assert.strictEqual(I.withoutEntry(`C:\\a;${D}2;C:\\b`, D, env), `C:\\a;${D}2;C:\\b`, 'a longer name is another folder');
assert.ok(I.holds('%APPDATA%\\MacShare\\plugin-data\\twindesk-cli\\bin', D, env));
assert.throws(() => I.withEntry('x'.repeat(32760), D, env), /full/);
for (const bad of ['C:\\a;b', 'C:\\%X%', 'C:\\"', 'C:\\a\nb']) assert.throws(() => I.withEntry('', bad, env));

// ---- the change, on a registry of our own ----
const reg = (value, kind) => {
  const r = { value, kind, writes: 0, other: null,
    read: async () => ({ value: r.value, kind: r.kind }),
    write: async (expect, v, k) => { if (r.other) { r.value = r.other; r.other = null; } if (expect.value !== r.value || expect.kind !== r.kind) return { ok: false, why: 'changed' }; r.writes++; if (v === null) { r.value = null; r.kind = 'None'; } else { r.value = v; r.kind = k; } return { ok: true }; } };
  return r;
};
const make = (r, name = 'd') => new I.Install({ system: 'win', dir: path.join(tmp, name), exe: 'C:\\Users\\me\\AppData\\Local\\Programs\\TwinDesk\\TwinDesk.exe', script: path.join(tmp, name, '..', 'plugins', 'cli', 'twindesk.js'), env, reg: r });

(async () => {
  for (const kind of ['String', 'ExpandString']) {
    const long = Array.from({ length: 200 }, (_, i) => `C:\\Program Files\\Tool number ${i}`).join(';') + ';%USERPROFILE%\\bin'; // over 2047 and 1024: what setx cuts off
    const r = reg(long, kind), i = make(r, kind);
    fs.mkdirSync(i.dir, { recursive: true });
    await i.add();
    assert.ok(i.on && r.kind === kind && r.value === `${long};${i.bin}`, 'whole, and of the type it had');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(i.dir, 'path-backup.json'), 'utf8')).value, long);
    await i.add();
    assert.strictEqual(r.writes, 1, 'there already: nothing written');
    await i.remove();
    assert.ok(!i.on && r.value === long && r.kind === kind && !fs.existsSync(i.bin));
    await i.remove();
    assert.strictEqual(r.writes, 2);
  }
  { // none yet
    const r = reg(null, 'None'), i = make(r, 'none');
    await i.add();
    assert.deepStrictEqual([r.value, r.kind], [i.bin, 'ExpandString']);
  }
  { // an installer wrote in between: its entry stays
    const r = reg('C:\\a', 'String'), i = make(r, 'race');
    r.other = 'C:\\a;C:\\new';
    await i.add();
    assert.strictEqual(r.value, `C:\\a;C:\\new;${i.bin}`);
  }
  for (const [v, k] of [['a', 'MultiString'], [7, 'DWord']]) { const r = reg(v, k); await assert.rejects(make(r, k).add(), /left alone/); assert.strictEqual(r.writes, 0); }
  { // two presses at once, and someone else's twindesk
    const r = reg('', 'String'), i = make(r, 'twice');
    const [a, b] = await Promise.allSettled([i.add(), i.add()]);
    assert.ok(a.status === 'fulfilled' && b.status === 'rejected');
    fs.writeFileSync(i.shim, '@echo mine');
    assert.strictEqual(i.on, false);
    await assert.rejects(i.add(), /another/);
    await i.remove();
    assert.strictEqual(fs.readFileSync(i.shim, 'utf8'), '@echo mine');
  }

  // ---- Mac and Linux: a file in ~/.local/bin of a made-up home ----
  {
    const home = path.join(tmp, 'home'), i = new I.Install({ system: 'linux', dir: tmp, home, exe: process.execPath, script: "/x/it's here/twindesk.js" });
    await i.add();
    const t = fs.readFileSync(i.shim, 'utf8');
    assert.ok(t.startsWith('#!/bin/sh\n') && t.includes("'/x/it'\\''s here/twindesk.js'"));
    assert.deepStrictEqual(fs.readdirSync(home), ['.local'], 'no profile file');
    if (HERE !== 'win') assert.strictEqual(fs.statSync(i.shim).mode & 0o111, 0o111);
    await i.remove();
    assert.ok(!fs.existsSync(i.shim) && fs.existsSync(i.bin));
  }
  // The sh file runs, with odd words (Git's sh on Windows).
  {
    const js = path.join(tmp, "it's $x.js").replace(/\\/g, '/');
    fs.writeFileSync(js, 'console.log(JSON.stringify(process.argv.slice(2)))');
    const f = path.join(tmp, 'shim.sh');
    fs.writeFileSync(f, I.shimText({ system: 'linux', exe: process.execPath.replace(/\\/g, '/'), script: js }));
    const words = ['a b', "it's", '$HOME', '`x`', '"q"', '', '*', '\\'];
    const by = path.join(tmp, 'by.sh'); // the words from a script: Windows' own quoting isn't what is tested here
    fs.writeFileSync(by, `sh '${f.replace(/\\/g, '/')}' ${words.map((w) => `'${w.replace(/'/g, "'\\''")}'`).join(' ')}\n`);
    const r = spawnSync('sh', [by.replace(/\\/g, '/')], { encoding: 'utf8' });
    if (r.error) console.log('install: no sh here, the sh file wasn’t run'); else assert.deepStrictEqual(JSON.parse(r.stdout), words, r.stderr);
  }

  // ---- the .cmd file's text ----
  const js = 'C:\\Users\\me\\AppData\\Roaming\\MacShare\\plugins\\twindesk-cli\\cli\\twindesk.js', dir = path.win32.dirname(D);
  const t = I.shimText({ system: 'win', exe: 'C:\\Users\\Jörg\\AppData\\Local\\Programs\\TwinDesk\\TwinDesk.exe', script: js, dir, env: { LOCALAPPDATA: 'C:\\Users\\Jörg\\AppData\\Local' } });
  assert.ok(t.includes('"%LOCALAPPDATA%\\Programs\\TwinDesk\\TwinDesk.exe" "%~dp0..\\..\\..\\plugins\\twindesk-cli\\cli\\twindesk.js" %*') && !/[^\x00-\x7f]/.test(t));
  assert.strictEqual(I.cmdPath('D:\\100% mine\\T.exe', {}), 'D:\\100%% mine\\T.exe');
  assert.throws(() => I.shimText({ system: 'win', exe: 'D:\\日本\\T.exe', script: js, dir, env: {} }), /letters/);

  // ---- the PowerShell part, in the real Windows PowerShell, on a made-up key: no registry ----
  if (process.platform === 'win32') {
    const fake = `
Add-Type -TypeDefinition 'using System; using Microsoft.Win32; public class FakeKey { public object V; public RegistryValueKind K; public bool Has; public int W;
 public string[] GetValueNames() { return Has ? new string[] { "TEMP", "Path" } : new string[] { "TEMP" }; }
 public object GetValue(string n, object d, RegistryValueOptions o) { if (o != RegistryValueOptions.DoNotExpandEnvironmentNames) throw new Exception("expanded"); return Has ? V : d; }
 public RegistryValueKind GetValueKind(string n) { return K; }
 public void SetValue(string n, object v, RegistryValueKind k) { V = v; K = k; Has = true; W++; }
 public void DeleteValue(string n, bool t) { Has = false; W++; } }'`;
    const ps = (start, asked) => I.powershell(`${I.REG_IN}\n${fake}\n${I.REG_FN}\n$key = New-Object FakeKey\n$key.Has = $in.start.has; if ($key.Has) { $key.V = [string]$in.start.value; $key.K = $in.start.kind }\n$a = Td-Path $key $in\n$r = @{ a = $a; has = $key.Has; value = $key.V; kind = $key.K.ToString(); writes = $key.W }\n${I.REG_OUT}`, { ...asked, start });
    const odd = '%USERPROFILE%\\bin;C:\\Jörg\\日本;"C:\\a;b";$x`y\'z;';
    const was = { has: true, value: odd, kind: 'ExpandString' };
    assert.deepStrictEqual((await ps(was, { op: 'read' })).a, { ok: true, value: odd, kind: 'ExpandString' });
    const w = await ps(was, { op: 'write', expect: { value: odd, kind: 'ExpandString' }, value: odd + D, kind: 'ExpandString' });
    assert.ok(w.a.ok && w.value === odd + D && w.kind === 'ExpandString' && w.writes === 1, JSON.stringify(w));
    const c = await ps(was, { op: 'write', expect: { value: odd.toUpperCase(), kind: 'ExpandString' }, value: 'x', kind: 'ExpandString' });
    assert.ok(!c.a.ok && c.a.why === 'changed' && c.writes === 0);
    const n = await ps({ has: false }, { op: 'write', expect: { value: null, kind: 'None' }, value: 'C:\\q', kind: 'ExpandString' });
    assert.ok(n.a.ok && n.value === 'C:\\q' && n.kind === 'ExpandString');
  }
  // ---- what it starts and runs with, in TwinDesk 3 and 4 ----
  const { programs, code } = require('../main.js'), at = path.join(tmp, 'four'), shell = path.join(at, 'bin', 'twindesk'), res = path.join(at, 'bin', 'resources', 'app');
  assert.deepStrictEqual(programs('linux', '', { TWINDESK_SHELL: shell, TWINDESK_SHELL_APP: '/a/linux', TWINDESK_SHELL_ENGINE: '/e' }), { start: shell, args: ['--app=/a/linux', '--engine=/e'], exe: process.execPath });
  assert.deepStrictEqual(programs('win', '', { TWINDESK_SHELL: shell }), { start: shell, args: [], exe: process.execPath });
  assert.strictEqual(programs('linux', '', { TWINDESK_SHELL: shell, APPIMAGE: '/x.AppImage' }).start, '/x.AppImage');
  assert.strictEqual(programs('mac', '', {}).start, process.execPath);
  assert.strictEqual(code('/app/shared/plugin-host.js', {}), '/app'); assert.strictEqual(code('', {}), ''); assert.strictEqual(code('', { TWINDESK_SHELL: shell }), '');
  for (const d of [res, path.join(at, 'dev')]) { fs.mkdirSync(path.join(d, 'shared'), { recursive: true }); fs.writeFileSync(path.join(d, 'shared', 'plugin-control.js'), ''); }
  assert.strictEqual(code('', { TWINDESK_SHELL: shell }), res);
  assert.strictEqual(code('', { TWINDESK_SHELL: shell, TWINDESK_SHELL_APP: path.join(at, 'dev', 'linux') }), path.join(at, 'dev'));
  console.log('install: ok');
})().catch((e) => { console.error(e); process.exit(1); });
