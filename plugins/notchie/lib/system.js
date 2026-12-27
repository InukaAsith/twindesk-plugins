// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// This computer's own notifications, off until it is turned on. Windows keeps them in a database of the user's, read when
// its file changes, never on a timer; a Linux desktop tells the session bus. Kept in memory only.
//   new System({os, heard(n), changed()}) → start(), stop(), list(), dismiss(id), clear(), why
'use strict';

const fs = require('fs');
const path = require('path');
const { Icons, sources } = require('./toast-icons.js');

const MAX = 40;
const OURS = /twindesk|macshare/i; // a phone's, shown here by TwinDesk: those come from the phone itself
const clean = (s, n) => String(s || '').replace(/&(lt|gt|quot|apos|amp|#x?[0-9a-f]+);/gi, (m, x) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[x.toLowerCase()] || code(x))).trim().slice(0, n);
const code = (x) => { const c = /^#x/i.test(x) ? parseInt(x.slice(2), 16) : parseInt(x.slice(1), 10); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ' '; };

// A toast's XML → {title, text}
function toast(xml) {
  const body = String(xml || '').replace(/<(actions|header|commands)\b[\s\S]*?<\/\1>/gi, '');
  const said = [...body.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/gi)].filter((m) => !/placement\s*=\s*["']attribution/i.test(m[1])).map((m) => clean(m[2].replace(/^<!\[CDATA\[|\]\]>$/g, ''), 1000)).filter(Boolean);
  return { title: said[0] || '', text: said.slice(1).join('\n') };
}
const appName = (id) => { const s = String(id).replace(/^.*[\\/]/, '').replace(/![^!]*$/, '').replace(/_[a-z0-9]{13}$/i, '').replace(/\.exe$/i, ''); return (s.split('.').pop() || s).replace(/^\w/, (c) => c.toUpperCase()); };

class Windows {
  constructor(o) { Object.assign(this, o); this.file ||= path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Notifications', 'wpndatabase.db'); this.gone = new Set(); this.names = new Map(); this.pending = new Set(); }

  start() {
    const { DatabaseSync } = require('node:sqlite');
    this.db = new DatabaseSync(this.file, { readOnly: true });
    this.db.exec('PRAGMA busy_timeout = 200');
    this.q = this.db.prepare(`SELECT n.Id AS id, h.PrimaryId AS app, h.RecordId AS handler, CAST(n.ArrivalTime / 10000 - 11644473600000 AS INTEGER) AS at, n.Payload AS xml
      FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId WHERE n.Type = 'toast' ORDER BY n.Id DESC LIMIT ${MAX}`);
    this.name = this.db.prepare("SELECT AssetValue AS name FROM HandlerAssets WHERE HandlerId = ? AND AssetKey = 'DisplayName'");
    this.logo = this.db.prepare("SELECT AssetValue AS uri FROM HandlerAssets WHERE HandlerId = ? AND AssetKey = 'IconUri'");
    this.icons = new Icons();
    this.now = this.read();
    this.pictures(this.now);
    this.last = this.now.reduce((n, x) => Math.max(n, x.n), 0);
    this.watch = fs.watch(path.dirname(this.file), (_e, f) => { if (!f || String(f).startsWith('wpndatabase.db')) this.soon(); });
    this.watch.on('error', () => {});
  }

  soon() { this.timer ||= setTimeout(() => { this.timer = null; try { this.look(); } catch (_) { /* locked for a moment: its next change */ } }, 120); }

  called(row) {
    if (!this.names.has(row.handler)) { let n = ''; try { n = String((this.name.get(row.handler) || {}).name || ''); } catch (_) { /* none */ } this.names.set(row.handler, n && !/^ms-resource:/i.test(n) ? n.slice(0, 80) : appName(row.app)); }
    return this.names.get(row.handler);
  }

  read() {
    const prior = new Map(this.list().map((x) => [x.id, x]));
    return this.q.all().filter((x) => !OURS.test(x.app)).map((x) => {
      const id = `sys:${x.id}`, xml = Buffer.from(x.xml || '').toString('utf8');
      const old = prior.get(id);
      if (old && old.xml === xml && old.app === x.app) return old;
      return { n: Number(x.id), id, app: String(x.app), appName: this.called(x), at: Number(x.at), xml, handler: x.handler, picture: sources(xml, clean, true).some((u) => !/^https?:/i.test(u)), ...toast(xml) };
    }).filter((x) => (x.title || x.text) && !this.gone.has(x.id));
  }

  pictures(rows) {
    for (const x of rows) {
      let uri = '';
      try { uri = this.logo.get(x.handler)?.uri || ''; } catch (_) { /* no registered logo */ }
      this.icons.get(x.app, sources(x.xml, clean), uri).then((icon) => {
        if (!this.db || !this.now.includes(x)) return;
        x.icon = icon;
        if (icon) this.changed();
        this.announce();
      });
    }
  }

  photo(id) { const x = this.list().find((y) => y.id === id); return x && this.icons ? this.icons.photo(x.app, sources(x.xml, clean, true)).catch(() => '') : ''; }

  // A toast can change while its picture loads. Keep its place by ID and use the latest row.
  announce() {
    for (const id of this.pending) {
      const x = this.now.find((row) => row.id === id);
      if (x && x.icon === undefined) break;
      this.pending.delete(id);
      if (x) this.heard(x);
    }
  }

  look() {
    if (!this.db) return;
    const was = this.now, now = this.now = this.read();
    const fresh = now.filter((x) => x.n > this.last).reverse();
    for (const x of fresh) { this.pending.add(x.id); this.last = x.n; }
    const added = now.filter((x) => !was.includes(x));
    this.pictures(added);
    this.announce();
    if (added.length || was.length !== now.length) this.changed();
  }

  list() { return this.now || []; }
  drop(ids) { for (const id of ids) this.gone.add(id); this.now = this.list().filter((x) => !this.gone.has(x.id)); this.announce(); }
  stop() { clearTimeout(this.timer); this.timer = null; if (this.watch) this.watch.close(); if (this.db) this.db.close(); this.db = this.watch = null; this.now = []; this.pending.clear(); }
}

// org.freedesktop.Notifications.Notify(app, replaces, icon, title, body, …), as dbus-monitor writes it: the strings, in order.
class Bus {
  constructor(o) { Object.assign(this, o); this.now = []; this.n = 0; }

  start() {
    this.proc = (this.spawn || require('child_process').spawn)('dbus-monitor', ['--session', "interface='org.freedesktop.Notifications',member='Notify',type='method_call'"], { stdio: ['ignore', 'pipe', 'ignore'] });
    this.proc.on('error', () => { this.why = 'dbus-monitor isn’t installed'; });
    let rest = '', said = null;
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop().slice(-20000);
      for (const l of lines) {
        if (/^method call/.test(l)) { said = /member=Notify\b/.test(l) ? { s: [], open: false } : null; continue; }
        if (!said) continue;
        if (said.open) { said.s[said.s.length - 1] += `\n${l}`; } else { const m = /^ {3}string "([\s\S]*)$/.exec(l); if (m) said.s.push(m[1]); else { if (/^ {3}(array|int32)/.test(l) && said.s.length >= 4) { this.add(said.s); said = null; } continue; } }
        const at = said.s.length - 1, v = said.s[at];
        said.open = !v.endsWith('"');
        if (!said.open) said.s[at] = v.slice(0, -1);
      }
    });
  }

  add([app, , title, body]) {
    if (OURS.test(app) || !(title || body)) return;
    const x = { id: `sys:${++this.n}`, app, appName: clean(app, 80), title: clean(title, 200), text: clean(body.replace(/<[^>]*>/g, ''), 1000), at: Date.now() };
    this.now = [x, ...this.now].slice(0, MAX);
    this.heard(x); this.changed();
  }

  list() { return this.now; }
  drop(ids) { this.now = this.now.filter((x) => !ids.includes(x.id)); }
  stop() { if (this.proc) this.proc.kill(); this.proc = null; this.now = []; }
}

class System {
  constructor(o) { this.o = o; this.why = ''; this.src = null; }

  static on(os) { return os !== 'mac'; } // a Mac tells no app of them without Full Disk Access

  start() {
    if (this.src) return;
    const src = new (this.o.os === 'win' ? Windows : Bus)(this.o);
    try { src.start(); this.src = src; this.why = ''; } catch (e) { try { src.stop(); } catch (_) { /* never open */ } this.why = 'The system’s notifications can’t be read'; this.o.log(`system notifications: ${e.message}`); }
  }

  list() { return this.src ? this.src.list() : []; }
  photo(id) { return this.src && this.src.photo ? this.src.photo(id) : ''; } // the picture it came with, a data URL or ''
  dismiss(id) { if (this.src) this.src.drop([id]); }
  clear() { if (this.src) this.src.drop(this.list().map((x) => x.id)); }
  stop() { if (this.src) this.src.stop(); this.src = null; }
}

module.exports = { System, Windows, Bus, toast, appName };
