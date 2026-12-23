// TwinDesk plugins. GPL-3.0, see LICENSE.
// Puts the command where a terminal finds it, for this user only, and takes it away again.
//   Windows     <data>\bin\twindesk.cmd, and that folder at the end of the user's PATH
//   Mac, Linux  ~/.local/bin/twindesk; a shell's profile is never edited, the line to add is shown
// The registry is behind `reg` (regWindows below), so tests give one of their own.
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARK = 'TwinDesk CLI command. Written by the TwinDesk CLI plugin';
const MAX_PATH = 32767; // what Windows gives an environment variable

// ---- the user's PATH as text: nothing but our own entry is ever touched ----

// Its entries with where each is; a ; inside quotes isn't a separator.
function entries(value) {
  const out = [];
  let from = 0, quoted = false;
  for (let i = 0; i <= value.length; i++) {
    if (value[i] === '"') quoted = !quoted;
    if (i === value.length || (value[i] === ';' && !quoted)) { out.push({ from, to: i, text: value.slice(from, i) }); from = i + 1; }
  }
  return out;
}
const expand = (s, env) => s.replace(/%([^%;]+)%/g, (all, n) => { const k = Object.keys(env).find((x) => x.toLowerCase() === n.toLowerCase()); return k ? env[k] : all; });
const plain = (s, env) => expand(s.trim().replace(/"/g, ''), env).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const holds = (value, dir, env = process.env) => entries(value || '').some((e) => plain(e.text, env) === plain(dir, {}));

function withEntry(value, dir, env = process.env) {
  if (/[;"%\u0000-\u001f]/.test(dir)) throw new Error('The folder’s name can’t be in PATH');
  if (holds(value, dir, env)) return value;
  const next = value + (value && !value.endsWith(';') ? ';' : '') + dir;
  if (next.length > MAX_PATH) throw new Error('Your PATH is full');
  return next;
}
function withoutEntry(value, dir, env = process.env) {
  let out = value;
  for (const e of entries(value).reverse()) {
    if (plain(e.text, env) !== plain(dir, {})) continue;
    out = e.from > 0 ? out.slice(0, e.from - 1) + out.slice(e.to) : out.slice(e.to + 1);
  }
  return out;
}

// ---- the registry ----

// Reads or writes HKCU\Environment\Path as it is stored: %NAMES% not filled in, its type kept. A write says what it read
// before and is refused when that has changed meanwhile; it reads back what it wrote. $k is the key, so a test can pass another.
const REG_FN = `
function Td-Path($k, $in) {
  $has = @($k.GetValueNames()) -contains 'Path'
  $v = $null; $kind = 'None'
  if ($has) { $v = $k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames); $kind = $k.GetValueKind('Path').ToString() }
  if ($in.op -eq 'read') { return @{ ok = $true; value = $v; kind = $kind } }
  if ($kind -cne $in.expect.kind -or ($has -and $v -cne $in.expect.value)) { return @{ ok = $false; why = 'changed' } }
  if ($null -eq $in.value) { $k.DeleteValue('Path', $false); return @{ ok = $true } }
  if (@('String', 'ExpandString') -cnotcontains $in.kind) { return @{ ok = $false; why = 'type' } }
  $k.SetValue('Path', [string]$in.value, [Microsoft.Win32.RegistryValueKind]$in.kind)
  $now = $k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  return @{ ok = (($now -ceq $in.value) -and ($k.GetValueKind('Path').ToString() -ceq $in.kind)); why = 'not kept' }
}`;
const REG_IN = `$ErrorActionPreference = 'Stop'
$in = [Console]::In.ReadToEnd() | ConvertFrom-Json`;
const REG_OUT = `[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $r -Compress))))`;
// Removing a variable that isn't there is how .NET tells open programs that the environment changed.
const REG_MAIN = `${REG_IN}
${REG_FN}
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', ($in.op -ne 'read'))
try { $r = Td-Path $key $in } finally { $key.Close() }
if ($r.ok -and $in.op -ne 'read') { [Environment]::SetEnvironmentVariable('TWINDESK_CLI_REFRESH', $null, 'User') }
${REG_OUT}`;

const ascii = (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
function powershell(script, input) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, reject) => {
    const p = execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30000, maxBuffer: 1 << 20 }, (e, out) => {
      if (e) return reject(new Error('Windows didn’t let TwinDesk read or change PATH'));
      try { resolve(JSON.parse(Buffer.from(String(out).trim(), 'base64').toString('utf8'))); } catch (_) { reject(new Error('Windows gave no answer about PATH')); }
    });
    p.stdin.on('error', () => {});
    p.stdin.end(ascii(input));
  });
}
const regWindows = {
  read: async () => { const r = await powershell(REG_MAIN, { op: 'read' }); return { value: r.value, kind: r.kind }; },
  write: (expect, value, kind) => powershell(REG_MAIN, { op: 'write', expect, value, kind }),
};

// One change of the stored PATH: read, work out, write only if nobody changed it meanwhile (tried again a few times).
// keep(old) gets the old one first, as the backup.
async function changePath(reg, change, keep) {
  for (let i = 0; i < 4; i++) {
    const was = await reg.read();
    if (!['String', 'ExpandString', 'None'].includes(was.kind) || (was.kind !== 'None' && typeof was.value !== 'string')) throw new Error('Your PATH isn’t stored as text, so it is left alone');
    const old = was.kind === 'None' ? '' : was.value;
    const next = change(old);
    if (next === old) return { changed: false, old: was };
    if (keep) keep(was);
    const made = was.kind === 'None'; // Windows' own type for one that isn't there yet
    const r = await reg.write(was, next, made ? 'ExpandString' : was.kind);
    if (r.ok) return { changed: true, old: was };
    if (r.why !== 'changed') throw new Error('Windows didn’t keep the new PATH');
  }
  throw new Error('Something else keeps changing your PATH. Try again');
}

// ---- the command's file ----

// A path in a .cmd file: one inside the user's folders is written with %LOCALAPPDATA% and the like, since a .cmd file is
// read in the console's old character set and a name with other letters would break; a % is doubled.
function cmdPath(p, env = process.env) {
  for (const n of ['LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'ProgramFiles']) {
    const v = env[n];
    if (v && p.toLowerCase().startsWith(v.toLowerCase() + '\\')) return `%${n}%${p.slice(v.length).replace(/%/g, '%%')}`;
  }
  return p.replace(/%/g, '%%');
}
const sh = (s) => `'${s.replace(/'/g, "'\\''")}'`;

function shimText({ system, exe, script, dir, env }) {
  if (/["\r\n]/.test(exe + script)) throw new Error('TwinDesk’s folder has a name a command can’t use');
  if (system === 'win') {
    // From this file's own folder: plugin-data\\twindesk-cli\\bin to plugins\\twindesk-cli
    const rel = path.win32.relative(path.win32.join(dir, 'bin'), script);
    const js = path.win32.isAbsolute(rel) ? cmdPath(script, env) : `%~dp0${rel.replace(/%/g, '%%')}`;
    const run = cmdPath(exe, env);
    if (/[^\x20-\x7e]/.test(js + run)) throw new Error('TwinDesk’s folder has letters a .cmd file can’t use');
    return ['@echo off', `rem ${MARK}.`, 'setlocal DisableDelayedExpansion', 'set "ELECTRON_RUN_AS_NODE=1"',
      `if not exist "${js}" (`, '  echo TwinDesk CLI is off or was uninstalled. >&2', '  exit /b 3', ')',
      `if not exist "${run}" (`, '  echo TwinDesk was not found where it was. Start it once, then try again. >&2', '  exit /b 3', ')',
      `"${run}" "${js}" %*`, 'exit /b %ERRORLEVEL%', ''].join('\r\n');
  }
  return ['#!/bin/sh', `# ${MARK}.`,
    `if [ ! -f ${sh(script)} ]; then echo 'TwinDesk CLI was uninstalled. This file can be deleted: '"$0" >&2; exit 3; fi`,
    `if [ ! -x ${sh(exe)} ]; then echo 'TwinDesk was not found where it was. Start it once, then try again.' >&2; exit 3; fi`,
    `ELECTRON_RUN_AS_NODE=1 exec ${sh(exe)} ${sh(script)} "$@"`, ''].join('\n');
}

const binOf = (o) => (o.system === 'win' ? path.join(o.dir, 'bin') : path.join(o.home || os.homedir(), '.local', 'bin'));
const shimOf = (o) => path.join(binOf(o), o.system === 'win' ? 'twindesk.cmd' : 'twindesk');
const text = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return null; } };

// o: {system, dir (plugin-data), script, exe, home?, env?, reg?}
class Install {
  constructor(o) { Object.assign(this, o); this.reg = o.reg || regWindows; this.note = path.join(this.dir, 'install.json'); this.busy = false; }
  get shim() { return shimOf(this); }
  get bin() { return binOf(this); }
  get on() { const t = text(this.shim); return t !== null && t.includes(MARK); }

  _write() {
    const t = shimText(this), had = text(this.shim);
    if (had !== null && !had.includes(MARK)) throw new Error(`There is another ${this.shim}. It is left alone`);
    if (had === t) return false;
    fs.mkdirSync(this.bin, { recursive: true });
    const tmp = `${this.shim}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, t, { mode: 0o755 });
    fs.renameSync(tmp, this.shim);
    return true;
  }
  // The app moved or was updated: the file says where it is now. Only one that's there already.
  refresh() { return this.on ? this._write() : false; }

  async _one(fn) {
    if (this.busy) throw new Error('One moment');
    this.busy = true;
    try { return await fn(); } finally { this.busy = false; }
  }
  add() {
    return this._one(async () => {
      this._write();
      if (this.system !== 'win') return;
      await changePath(this.reg, (v) => withEntry(v, this.bin, this.env), (was) => fs.writeFileSync(path.join(this.dir, 'path-backup.json'), JSON.stringify({ at: new Date().toISOString(), ...was }, null, 2), { mode: 0o600 }));
    });
  }
  remove() {
    return this._one(async () => {
      // PATH first: when that fails, the command is still whole.
      if (this.system === 'win') await changePath(this.reg, (v) => withoutEntry(v, this.bin, this.env));
      if (this.on) fs.rmSync(this.shim, { force: true });
      if (this.system === 'win') { try { fs.rmdirSync(this.bin); } catch (_) { /* something of the person's in it */ } }
    });
  }
}

module.exports = { Install, MARK, REG_FN, REG_IN, REG_OUT, entries, holds, withEntry, withoutEntry, changePath, shimText, cmdPath, powershell, regWindows, ascii };
