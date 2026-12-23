// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents: who they are and what each may do. No I/O: load() and dump() give and take plain data (kept sealed by
// ctx.secret), and a key is only ever kept as its SHA-256.
'use strict';

const crypto = require('crypto');
const { line, phonePath } = require('./text.js');

const HERE = ''; // this computer, where a device id would be
const LEVELS = ['off', 'ask', 'allow'];

// kind: read | change. each: a device can have its own level. never: asked every time, no Allow. careful: asked at
// least once even on Allow, showing exactly what will happen.
const PERMS = [
  { id: 'status', group: 'Devices', label: 'Devices and their status', kind: 'read', each: true, start: 'allow' },
  { id: 'notifs.read', group: 'Notifications', label: 'Read notifications', kind: 'read', each: true, start: 'ask' },
  { id: 'notifs.act', group: 'Notifications', label: 'Reply to and dismiss notifications', kind: 'change', each: true, start: 'ask' },
  { id: 'sms.read', group: 'Messages', label: 'Read messages', kind: 'read', each: true, start: 'ask' },
  { id: 'sms.send', group: 'Messages', label: 'Send messages', kind: 'change', each: true, start: 'ask', careful: true },
  { id: 'contacts', group: 'Contacts', label: 'Contacts', kind: 'read', each: true, start: 'ask' },
  { id: 'calls.log', group: 'Calls', label: 'Call list', kind: 'read', each: true, start: 'ask' },
  { id: 'calls.make', group: 'Calls', label: 'Call, answer and hang up', kind: 'change', each: true, start: 'off', never: true },
  { id: 'photos.read', group: 'Photos', label: 'See photos', kind: 'read', each: true, start: 'ask' },
  { id: 'photos.save', group: 'Photos', label: 'Save photos to this computer', kind: 'change', each: true, start: 'ask' },
  { id: 'photos.delete', group: 'Photos', label: 'Delete photos', kind: 'change', each: true, start: 'off', never: true },
  { id: 'files.read', group: 'Phone files', label: 'See and save the phone’s files', kind: 'read', each: true, start: 'off' },
  { id: 'files.write', group: 'Phone files', label: 'Put, rename and make folders', kind: 'change', each: true, start: 'off' },
  { id: 'files.delete', group: 'Phone files', label: 'Delete the phone’s files', kind: 'change', each: true, start: 'off', never: true },
  { id: 'media', group: 'Media', label: 'What is playing, and its controls', kind: 'read', each: true, start: 'ask' },
  { id: 'apps', group: 'Apps', label: 'List and open the phone’s apps', kind: 'read', each: true, start: 'ask' },
  { id: 'toggles', group: 'Phone', label: 'Phone switches, volume, ring and lock', kind: 'change', each: true, start: 'ask' },
  { id: 'send', group: 'Files', label: 'Send files of this computer', kind: 'change', each: true, start: 'ask', careful: true },
  { id: 'clip.read', group: 'Clipboard', label: 'Read the clipboard', kind: 'read', start: 'off' },
  { id: 'clip.write', group: 'Clipboard', label: 'Change the clipboard, here and on devices', kind: 'change', each: true, start: 'ask' },
  { id: 'actions', group: 'This computer', label: 'Actions on this computer', kind: 'change', start: 'off', careful: true },
  { id: 'settings.read', group: 'TwinDesk', label: 'See TwinDesk’s settings and layout', kind: 'read', start: 'ask' },
  { id: 'settings.write', group: 'TwinDesk', label: 'Change TwinDesk’s settings and layout', kind: 'change', start: 'off', careful: true },
];
const PERM = Object.fromEntries(PERMS.map((p) => [p.id, p]));
const NO_LIMIT = 3, NO_MS = 10 * 60 * 1000; // this many no's in this long: paused
const MAX_AGENTS = 20, MAX_GRANTS = 200, MAX_FOLDERS = 20;

const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const TOKEN = /^[A-Za-z0-9_-]{43,200}$/;

const levels = (v, all) => {
  const out = {};
  for (const p of PERMS) {
    const l = isObj(v) && LEVELS.includes(v[p.id]) ? v[p.id] : all ? p.start : null;
    if (l && (all || p.each)) out[p.id] = p.never && l === 'allow' ? 'ask' : l;
  }
  return out;
};
const strings = (v, max, len) => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x.length <= len).slice(0, max);

function clean(a) {
  if (!isObj(a) || !/^[0-9a-f]{12}$/.test(a.id || '') || !/^[0-9a-f]{64}$/.test(a.hash || '')) return null;
  const dev = {};
  for (const [id, d] of Object.entries(isObj(a.dev) ? a.dev : {}).slice(0, 50)) if (isObj(d) && id.length <= 100 && id !== '__proto__') dev[id] = { name: line(d.name), off: d.off === true, perms: levels(d.perms, false) };
  return {
    id: a.id, hash: a.hash, name: line(a.name, 40) || 'Agent', made: Number(a.made) || 0, until: Number(a.until) || 0, paused: a.paused === true, why: line(a.why, 200),
    codes: a.codes === true, later: a.later !== false, perms: levels(a.perms, true), dev,
    folders: strings(a.folders, MAX_FOLDERS, 1000).filter((f) => { try { return phonePath(f) === f; } catch (_) { return false; } }),
    local: strings(a.local, MAX_FOLDERS, 2000), grants: strings(a.grants, MAX_GRANTS, 3000), last: Number(a.last) || 0, nos: [],
  };
}

class Agents {
  constructor(saved, { now = () => Date.now(), save = () => {} } = {}) {
    this.now = now;
    this.save = save;
    let v = {};
    try { v = JSON.parse(saved || '{}'); } catch (_) { /* none yet */ }
    this.port = Number.isInteger(v.port) && v.port > 1023 && v.port < 65536 ? v.port : 0;
    this.list = (Array.isArray(v.agents) ? v.agents : []).map(clean).filter(Boolean).slice(0, MAX_AGENTS);
  }

  dump() { return JSON.stringify({ port: this.port, agents: this.list.map(({ nos, ...a }) => a) }); }
  get(id) { return this.list.find((a) => a.id === id) || null; }
  over(a) { return !!a.until && this.now() >= a.until; }
  usable() { return this.list.filter((a) => !this.over(a)); }

  add(name, hash = '') {
    if (this.list.length >= MAX_AGENTS) throw new Error(`Up to ${MAX_AGENTS} agents`);
    const token = hash ? '' : crypto.randomBytes(32).toString('base64url');
    const a = clean({ id: crypto.randomBytes(6).toString('hex'), hash: hash || sha(token), name, made: this.now(), folders: ['Download'] });
    this.list.push(a);
    this.save();
    return { agent: a, token };
  }
  renew(id) {
    const a = this.get(id), token = crypto.randomBytes(32).toString('base64url');
    a.hash = sha(token);
    this.save();
    return token;
  }
  remove(id) { this.list = this.list.filter((a) => a.id !== id); this.save(); }

  // Whose key this is. Every one is compared, in the same time whichever it is.
  find(hash) {
    const mine = Buffer.from(hash, 'hex');
    let found = null;
    for (const a of this.list) if (crypto.timingSafeEqual(mine, Buffer.from(a.hash, 'hex'))) found = a;
    return found;
  }

  pause(a, on, why = '') { a.paused = on; a.why = on ? why : ''; a.nos = []; this.save(); }
  // Why it may do nothing at all now, or ''.
  held(a) {
    if (!this.list.includes(a)) return 'This agent was removed from TwinDesk.';
    if (this.over(a)) return 'This agent’s access has ended. The person can renew it in TwinDesk, AI agents.';
    if (a.paused) return 'The person paused this agent in TwinDesk. Stop, and tell them.';
    return '';
  }

  hides(a, dev) { return dev !== HERE && (a.dev[dev] ? a.dev[dev].off : !a.later); }
  level(a, perm, dev = HERE) {
    if (this.hides(a, dev)) return 'off';
    const own = dev !== HERE && a.dev[dev] && a.dev[dev].perms[perm];
    return own || a.perms[perm];
  }
  // Is it worth telling the agent of this at all: on for something.
  anywhere(a, perm) { return a.perms[perm] !== 'off' || Object.values(a.dev).some((d) => !d.off && d.perms[perm] && d.perms[perm] !== 'off'); }

  // level null: as for every device. What was always allowed under it is asked again.
  setLevel(a, perm, level, dev = HERE, name = '') {
    const p = PERM[perm];
    if (!p || (level !== null && !LEVELS.includes(level)) || (level === 'allow' && p.never)) throw new Error('Not a choice for it');
    if (dev === HERE) { if (level === null) return; a.perms[perm] = level; } else {
      if (!p.each) return;
      const d = this.device(a, dev, name);
      if (level === null) delete d.perms[perm]; else d.perms[perm] = level;
    }
    a.grants = a.grants.filter((g) => { const [gp, gd] = JSON.parse(g); return gp !== perm || (dev !== HERE && gd !== dev); });
    this.save();
  }
  device(a, dev, name) {
    const d = a.dev[dev] ||= { name: line(name), off: !a.later, perms: {} };
    if (name) d.name = line(name);
    return d;
  }

  // 'off' | 'go' | 'ask', and whether "always" may be offered.
  // o: {never, careful, target}: what this very thing is, on top of what its permission says.
  decide(a, perm, dev, o = {}) {
    const p = PERM[perm], level = this.level(a, perm, dev);
    if (level === 'off') return { how: 'off' };
    if (p.never || o.never) return { how: 'ask', always: false };
    if (this.granted(a, perm, dev, '*') || (o.target && this.granted(a, perm, dev, o.target))) return { how: 'go' };
    if (level === 'allow' && !(p.careful || o.careful)) return { how: 'go' };
    // On Allow, one "always" is for all of it; on Ask, for the one person, folder or setting it was asked about.
    return { how: 'ask', always: true, target: level === 'allow' || !o.target ? '*' : o.target };
  }
  granted(a, perm, dev, target) { return a.grants.includes(JSON.stringify([perm, dev, target])); }
  grant(a, perm, dev, target) {
    const g = JSON.stringify([perm, dev, target]);
    if (g.length > 3000 || a.grants.includes(g)) return;
    a.grants = [...a.grants, g].slice(-MAX_GRANTS);
    this.save();
  }
  grantsOf(a, perm, dev) { return a.grants.filter((g) => { const [p, d] = JSON.parse(g); return p === perm && (dev === undefined || d === dev); }).length; }

  // A no: → true when it was one too many and the agent is paused now.
  no(a) {
    const t = this.now();
    a.nos = [...a.nos.filter((x) => t - x < NO_MS), t];
    if (a.nos.length < NO_LIMIT) return false;
    this.pause(a, true, `Paused after ${NO_LIMIT} no’s in 10 minutes`);
    return true;
  }
}

module.exports = { Agents, PERMS, PERM, LEVELS, HERE, TOKEN, sha };
