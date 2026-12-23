// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents: the tools. Few of them, each asking lib/gate.js before it touches anything, and answering with a sentence
// the agent can act on when it can't. What other people wrote is marked as theirs (text.js result()).
//
//   new Tools({ctx, agents, gate, log(agent, what, device, how)})
//   list(agent) → the MCP tool definitions this agent has;  call(caller, name, args, {signal, progress}) → a result
//   resources(agent), read(agent, uri);  forget(agentId), stop()
'use strict';

const fs = require('fs');
const path = require('path');
const { HERE, PERMS } = require('./agents.js');
const { Refused } = require('./gate.js');
const { str, hideCodes, plain, line, size, result, problem, phonePath, inPhone, localPath, localFile } = require('./text.js');

const FETCH_MS = 10 * 60 * 1000; // how long photos and files may take to arrive
const READ_MAX = 4 * 1024 * 1024; // of a file that arrived, as a resource
const INLINE_MAX = 60 * 1024; // its text in the answer itself
const THUMBS = 12;
const KNOWN = 3000; // photos remembered by id, to say which one it is before deleting it

const isPhone = (d) => d.os === 'android' || d.os === 'ios';
const iso = (t) => { const d = new Date(Number(t) || 0); return Number(t) > 0 && !Number.isNaN(d.getTime()) ? d.toISOString() : ''; };
const quote = (s) => `“${plain(s)}”`;
const bad = (text) => { throw new Refused('failed', text); };

// ---- schemas: the little of JSON Schema that's used here ----

const S = {
  text: (description, max = 200) => ({ type: 'string', description, maxLength: max }),
  int: (description, minimum, maximum) => ({ type: 'integer', description, minimum, maximum }),
  bool: (description) => ({ type: 'boolean', description }),
  one: (description, list) => ({ type: 'string', description, enum: list }),
  list: (description, maxItems, max = 1000) => ({ type: 'array', description, items: { type: 'string', maxLength: max }, minItems: 1, maxItems }),
};
const DEVICE = S.text('Name or id of the device, from devices. May be left out when only one phone is connected.', 100);
const CURSOR = S.text('next_cursor of the page before', 60);

// → '' or what's wrong with v, named so that the agent can put it right.
function wrong(schema, v, at = '') {
  const name = at || 'arguments';
  if (schema.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return `${name}: an object`;
    for (const k of schema.required || []) if (!Object.hasOwn(v, k)) return `${k} is needed`;
    for (const k of Object.keys(v)) {
      const own = schema.properties && Object.hasOwn(schema.properties, k) ? schema.properties[k] : null;
      if (!own) { if (schema.additionalProperties === false) return `No argument “${line(k)}” here. There is: ${Object.keys(schema.properties || {}).join(', ') || 'none'}`; continue; }
      const w = wrong(own, v[k], k);
      if (w) return w;
    }
    return '';
  }
  if (schema.type === 'array') {
    if (!Array.isArray(v)) return `${name}: a list`;
    if (v.length < (schema.minItems || 0) || v.length > schema.maxItems) return `${name}: ${schema.minItems || 0} to ${schema.maxItems} of them`;
    for (const x of v) { const w = wrong(schema.items, x, `each of ${name}`); if (w) return w; }
    return '';
  }
  if (schema.type === 'integer') return Number.isSafeInteger(v) && v >= schema.minimum && v <= schema.maximum ? '' : `${name}: a whole number from ${schema.minimum} to ${schema.maximum}`;
  if (schema.type === 'boolean') return typeof v === 'boolean' ? '' : `${name}: true or false`;
  if (schema.type === 'string') {
    if (typeof v !== 'string') return `${name}: text`;
    if (schema.enum && !schema.enum.includes(v)) return `${name}: one of ${schema.enum.join(', ')}`;
    return v.length > (schema.maxLength || 1000) ? `${name}: up to ${schema.maxLength || 1000} characters` : '';
  }
  return '';
}

// Actions that can do anything at all (type, press, open, run), or that others see at once: asked every time.
const ANY = /^(keys|text|macro|script|open|url|app|clip\.(paste|cut|copy)|obs\.(stream|record))$/;

class Tools {
  constructor(o) {
    Object.assign(this, o);
    this.photos = new Map(); // 'device/id' → {name, size, at, video}
    this.arriving = new Map(); // device → the save that's under way
    this.got = new Map(); // handle → {agent, path, name}
    this.seq = 0;
    this.onResources = () => {};
    this.all = this.build();
  }

  stop() { this.photos.clear(); this.got.clear(); }
  forget(id) { for (const [k, x] of this.got) if (x.agent === id) this.got.delete(k); }

  list(agent) {
    return this.all.filter((t) => !t.perms.length || t.perms.some((p) => this.agents.anywhere(agent, p))).map((t) => ({
      name: t.name, title: t.title, description: t.description,
      inputSchema: { type: 'object', properties: t.input, ...(t.required ? { required: t.required } : {}), additionalProperties: false },
      annotations: { title: t.title, readOnlyHint: !!t.reads, destructiveHint: !!t.destroys, idempotentHint: !!t.reads || !!t.same, openWorldHint: !!t.open },
    }));
  }

  // One call, from its arguments to its line in the activity. Never throws.
  async call(agent, name, args, { signal, progress }) {
    const t = this.all.find((x) => x.name === name);
    if (!t) return null;
    const call = { agent, signal, progress, outcome: '', device: '', what: t.title };
    try {
      this.gate.check(call);
      const w = wrong({ type: 'object', properties: t.input, required: t.required, additionalProperties: false }, args);
      if (w) bad(w);
      const r = await this.gate.race(call, Promise.resolve().then(() => t.run(args, call)));
      this.log(agent, call.what, call.device, call.outcome || 'done');
      return r;
    } catch (e) {
      this.log(agent, call.what, call.device, e instanceof Refused ? e.how : 'failed');
      return problem(line(e && e.message ? e.message : e, 600) || 'It didn’t work');
    }
  }

  // ---- devices ----

  devices(agent) {
    const phones = new Map(this.ctx.phone.devices().map((d) => [d.id, d]));
    return this.ctx.devices.list().map((d) => ({ ...d, ...phones.get(d.id) })).filter((d) => !this.agents.hides(agent, d.id));
  }

  // The one device meant. phones: only a phone will do; android: nor an iPhone, which shares none of it.
  pick(call, q, { phones = true, android = '' } = {}) {
    const all = this.devices(call.agent), fits = all.filter((d) => !phones || isPhone(d));
    const names = (l) => l.map((d) => `${line(d.name) || d.id} (${d.id})`).join(', ');
    let d;
    if (q === undefined || q === '') {
      if (fits.length !== 1) bad(fits.length ? `Which device? Connected: ${names(fits)}` : phones ? 'No phone is connected to TwinDesk now' : 'No device is connected to TwinDesk now');
      [d] = fits;
    } else {
      const want = q.trim().toLowerCase();
      const same = all.filter((x) => x.id === q.trim());
      const hits = same.length ? same : all.filter((x) => String(x.name).toLowerCase() === want);
      const near = hits.length ? hits : all.filter((x) => String(x.name).toLowerCase().includes(want));
      if (!near.length) bad(`No device “${line(q)}” is connected, or this agent may not use it. Connected: ${names(all) || 'none'}`);
      if (near.length > 1) bad(`More than one device fits “${line(q)}”: ${names(near)}. Use the id`);
      [d] = near;
      if (phones && !isPhone(d)) bad(`${line(d.name)} is a computer; this is for phones`);
    }
    if (android && d.os === 'ios') bad(`${line(d.name)} is an iPhone, which doesn’t share its ${android} with TwinDesk`);
    call.device = line(d.name) || d.id;
    return { id: d.id, name: line(d.name) || d.id, os: d.os };
  }

  // A page of a list that's all here: the cursor is where it starts.
  page(items, args, n) {
    const from = args.cursor === undefined ? 0 : /^\d{1,6}$/.test(args.cursor) ? Number(args.cursor) : bad('cursor: next_cursor as it was given');
    const limit = args.limit || n;
    return { items: items.slice(from, from + limit), ...(items.length > from + limit ? { next_cursor: String(from + limit) } : {}) };
  }
  text(call, s, around) { const t = str(s, 5000); return call.agent.codes ? t : hideCodes(t, around); }

  // ---- files that come here ----

  // Runs ask() and waits for a batch from that device with one of names: only what was asked for is ever told.
  async arrive(call, dev, names, ask) {
    const before = this.arriving.get(dev.id) || Promise.resolve();
    const mine = before.catch(() => {}).then(() => this.gate.race(call, this._arrive(call, dev, names, ask)));
    this.arriving.set(dev.id, mine);
    try { return await mine; } finally { if (this.arriving.get(dev.id) === mine) this.arriving.delete(dev.id); }
  }
  _arrive(call, dev, names, ask) {
    // It may have been given another name here: 'a (2).jpg'.
    const stem = (f) => { const x = path.parse(f); return `${x.name.replace(/ ?\(\d+\)$/, '')}${x.ext}`.toLowerCase(); };
    const want = new Set(names.map((n) => stem(n)));
    return new Promise((resolve, reject) => {
      const ends = [];
      const end = (fn, v) => { for (const f of ends.splice(0)) f(); call.signal.removeEventListener('abort', gone); fn(v); };
      const gone = () => end(resolve, null);
      call.signal.addEventListener('abort', gone);
      ends.push(this.ctx.events.on('file.received', (x) => {
        if (x.device && x.device !== dev.id) return;
        const paths = (x.paths || []).filter((p) => want.has(stem(path.basename(p))));
        if (paths.length) end(resolve, { paths, complete: x.complete !== false && paths.length >= want.size });
      }));
      ends.push(this.ctx.after(FETCH_MS, () => end(resolve, null)));
      ends.push(this.ctx.every(10000, () => call.progress(`Waiting for the files from ${dev.name}`)));
      Promise.resolve().then(ask).catch((e) => end(reject, e));
    });
  }
  keep(call, paths) {
    const out = paths.map((p) => {
      const id = `${++this.seq}`, name = path.basename(p);
      this.got.set(id, { agent: call.agent.id, path: p, name });
      if (this.got.size > 500) this.got.delete(this.got.keys().next().value);
      return { path: p, uri: `twindesk://received/${id}` };
    });
    this.onResources(call.agent);
    return out;
  }
  // A small text file's text, or null.
  _text(p, max) {
    try {
      if (fs.statSync(p).size > max) return null;
      const b = fs.readFileSync(p);
      return b.includes(0) ? null : new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch (_) { return null; }
  }

  resources(agent) {
    const mine = [...this.got].filter(([, x]) => x.agent === agent.id);
    return [
      { uri: 'twindesk://devices', name: 'devices', title: 'Connected devices', description: 'The devices connected to TwinDesk and what this agent may do with each', mimeType: 'application/json' },
      ...mine.map(([id, x]) => ({ uri: `twindesk://received/${id}`, name: x.name, description: 'A file this agent saved from a phone' })),
    ];
  }
  // → {contents} | null when there is none; throws a Refused.
  async read(agent, uri, o) {
    const call = { agent, ...o, outcome: '', device: '', what: 'Devices' };
    this.gate.check(call);
    if (uri === 'twindesk://devices') return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(this.overview(call)) }] };
    const m = /^twindesk:\/\/received\/(\d{1,9})$/.exec(uri), x = m && this.got.get(m[1]);
    if (!x || x.agent !== agent.id) return null;
    let st;
    try { st = fs.statSync(x.path); } catch (_) { bad('That file isn’t there any more'); }
    if (st.size > READ_MAX) bad(`Too large to read here (${size(st.size)}). It is at ${x.path}`);
    this.log(agent, 'Read a saved file', '', 'done');
    const text = this._text(x.path, READ_MAX);
    return { contents: [text === null ? { uri, mimeType: 'application/octet-stream', blob: fs.readFileSync(x.path).toString('base64') } : { uri, mimeType: 'text/plain', text }] };
  }

  overview(call) {
    const { agent } = call;
    const may = (dev) => {
      const out = { allowed: [], asks_first: [], off: [] };
      for (const p of PERMS) if (dev === HERE ? !p.each : p.each) out[{ allow: 'allowed', ask: 'asks_first', off: 'off' }[this.agents.level(agent, p.id, dev)]].push(p.label);
      return out;
    };
    const devices = this.devices(agent).filter((d) => this.agents.level(agent, 'status', d.id) !== 'off').map((d) => ({
      id: d.id, name: line(d.name), kind: isPhone(d) ? 'phone' : 'computer', os: d.os,
      ...(Number.isFinite(d.battery) && this.agents.decide(agent, 'status', d.id).how === 'go' ? { battery: d.battery, charging: !!d.charging } : {}), may: may(d.id),
    }));
    return { devices, this_computer: { name: line(this.ctx.system.name()), os: this.ctx.system.os, may: may(HERE) }, ...(this.gate.settings().readonly ? { read_only: true } : {}) };
  }

  // ---- the tools ----

  build() {
    const { ctx, gate } = this;
    const need = (...a) => gate.need(...a);
    const P = ctx.phone;
    const folders = (call, p) => (inPhone(p, call.agent.folders) ? p : bad(`This agent may only use these folders of phones: ${call.agent.folders.map((f) => f || 'all').join(', ') || 'none'}. The person can add one in TwinDesk, AI agents.`));
    const inside = (call, p) => (p && !call.agent.folders.some((f) => f.toLowerCase() === p.toLowerCase()) ? folders(call, p) : bad('That is the folder itself, not something in it'));
    // What's at a path of the phone, from the phone: the person is shown what is really there.
    const stat = async (dev, p) => {
      const at = p.lastIndexOf('/'), l = await P.files.list(p.slice(0, Math.max(0, at)), dev.id);
      return (l.items || []).find((x) => x.name === p.slice(at + 1)) || bad(`No “${line(p, 200)}” on ${dev.name}`);
    };
    const notif = (dev, id) => P.notifications.list(dev.id).find((x) => x.id === id) || bad('That notification is gone. Read the list again');
    const LIMIT = (n, max) => S.int(`How many, ${n} if left out`, 1, max);

    return [
      {
        name: 'devices', title: 'Devices', reads: true, perms: [],
        description: 'The phones and computers connected to TwinDesk, their battery, and what you may do with each: allowed, asks_first (the person is asked in a window, so say what you are about to do) or off. Start here. With device, also that phone’s switches (Wi-Fi, torch, Do Not Disturb, volume, ringer).',
        input: { device: S.text('One device, for its switches', 100) },
        run: async (a, call) => {
          const all = this.overview(call);
          if (a.device === undefined) return result(all);
          const dev = this.pick(call, a.device, { phones: false });
          await need(call, 'status', dev, { title: `see the status of ${dev.name}`, always: 'see the status of this device' });
          let switches = {};
          try { if (isPhone(dev)) switches = P.toggles.get(dev.id); } catch (_) { /* it hasn't said yet */ }
          return result({ ...all.devices.find((d) => d.id === dev.id), switches });
        },
      },
      {
        name: 'notifications_read', title: 'Read notifications', reads: true, open: true, perms: ['notifs.read'],
        description: 'A phone’s recent notifications, newest first: id, app, title, text, time, whether it can be replied to, and its buttons. One-time codes are hidden unless the person allows them.',
        input: { device: DEVICE, app: S.text('Only apps whose name has this in it', 60), limit: LIMIT(20, 50), cursor: CURSOR },
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { android: 'notifications' });
          await need(call, 'notifs.read', dev, { title: `read notifications of ${dev.name}`, always: 'read this phone’s notifications' });
          const all = P.notifications.list(dev.id).filter((x) => !a.app || `${x.appName} ${x.app}`.toLowerCase().includes(a.app.toLowerCase())).sort((x, y) => (y.at || 0) - (x.at || 0));
          const p = this.page(all, a, 20);
          return result({ device: dev.name, ...p, items: p.items.map((x) => { const around = `${x.appName || ''} ${x.title || ''}`; return { id: x.id, app: str(x.appName || x.app, 100), title: this.text(call, x.title, x.text), text: this.text(call, x.text, around), at: iso(x.at), can_reply: !!x.reply, buttons: (x.actions || []).map((b) => this.text(call, b.label, `${around} ${x.text}`)) }; }) }, { outside: true });
        },
      },
      {
        name: 'notifications_act', title: 'Act on a notification', open: true, destroys: true, perms: ['notifs.act'],
        description: 'Replies to a notification, presses one of its buttons, or dismisses it. A reply goes to other people: the person sees the exact text first.',
        input: { device: DEVICE, id: S.text('The notification’s id', 200), action: S.one('What to do', ['reply', 'press', 'dismiss']), text: S.text('For reply: the text', 2000), button: S.text('For press: the button’s label, as listed', 100) }, required: ['id', 'action'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { android: 'notifications' });
          gate.allowed(call, 'notifs.act', dev);
          const n = notif(dev, a.id);
          const what = `App: ${plain(n.appName || n.app)}\nNotification: ${quote(n.title)}\n${plain(str(n.text, 1000))}`;
          const same = () => { const now = notif(dev, a.id); if (now.title !== n.title || now.app !== n.app) bad('That notification has changed. Read the list again'); return now; };
          if (a.action === 'dismiss') {
            call.what = 'Dismiss a notification';
            await need(call, 'notifs.act', dev, { title: `dismiss a notification on ${dev.name}`, detail: what, always: 'dismiss this phone’s notifications', target: 'dismiss' });
            same();
            P.notifications.dismiss(a.id, dev.id);
            return result({ dismissed: true });
          }
          if (a.action === 'press') {
            call.what = 'Press a notification’s button';
            const i = (n.actions || []).findIndex((b) => b.label === a.button || (!call.agent.codes && a.button && hideCodes(b.label, `${n.appName} ${n.title} ${n.text}`) === a.button));
            if (i < 0) bad(`No such button. It has: ${(n.actions || []).map((b) => line(this.text(call, b.label, n.text))).join(', ') || 'none'}`);
            const { label } = n.actions[i];
            await need(call, 'notifs.act', dev, { title: `press a notification’s button on ${dev.name}`, detail: `Button: ${quote(label)}\n\n${what}`, never: true });
            if (((same().actions || [])[i] || {}).label !== label) bad('Its buttons have changed. Read the list again');
            await P.notifications.act(a.id, n.actions[i].i, dev.id);
            return result({ pressed: label }, { outside: true });
          }
          call.what = 'Reply to a notification';
          if (!n.reply) bad('That one can’t be replied to');
          if (!a.text || !a.text.trim()) bad('text is needed for a reply');
          await need(call, 'notifs.act', dev, { title: `send a reply from ${dev.name}`, detail: `Reply: ${quote(a.text)}\n\nTo:\n${what}`, always: 'reply to this app’s notifications with this title', careful: true, target: `reply ${n.app} ${n.title}`.slice(0, 500) });
          same();
          await P.notifications.reply(a.id, a.text, dev.id);
          return result({ sent: true });
        },
      },
      {
        name: 'messages_read', title: 'Read messages', reads: true, open: true, perms: ['sms.read'],
        description: 'Text messages (SMS) of an Android phone. Without conversation: the conversations, newest first. With conversation: its messages, the newest page first; next_cursor goes further back. One-time codes are hidden unless the person allows them.',
        input: { device: DEVICE, conversation: S.text('A conversation’s id', 20), search: S.text('Only conversations with this in the name, number or last message', 80), limit: LIMIT(20, 100), cursor: CURSOR },
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { android: 'messages' });
          await need(call, 'sms.read', dev, { title: `read messages on ${dev.name}`, always: 'read all of this phone’s messages' });
          if (a.conversation !== undefined) {
            if (a.cursor !== undefined && !/^\d{1,15}$/.test(a.cursor)) bad('cursor: next_cursor as it was given');
            const t = await P.messages.thread(a.conversation, { before: Number(a.cursor) || 0, n: a.limit || 20 }, dev.id);
            const at = t.items.map((m) => Number(m.at)).filter((x) => x > 0);
            const items = t.items.map((m) => ({ from: m.out ? 'the person' : str(m.from, 100), text: this.text(call, m.body, m.from), at: iso(m.at), ...(m.parts && m.parts.length ? { attachments: m.parts.length } : {}) }));
            return result({ device: dev.name, conversation: a.conversation, items, ...(t.more && at.length ? { next_cursor: String(Math.min(...at)) } : {}) }, { outside: true });
          }
          const q = (a.search || '').toLowerCase();
          const all = (await P.messages.threads(dev.id, 300)).filter((t) => !q || `${t.name} ${(t.addrs || []).join(' ')} ${t.snippet}`.toLowerCase().includes(q));
          const p = this.page(all, a, 20);
          return result({ device: dev.name, ...p, items: p.items.map((t) => ({ conversation: String(t.id), name: str(t.name, 200), numbers: (t.addrs || []).slice(0, 20).map((x) => str(x, 60)), last: this.text(call, t.snippet, `${t.name} ${t.addrs}`), last_from_person: !!t.out, at: iso(t.at), unread: Number(t.unread) || 0 })) }, { outside: true });
        },
      },
      {
        name: 'messages_send', title: 'Send a text message', open: true, destroys: true, perms: ['sms.send'],
        description: 'Sends one text message (SMS) from an Android phone to one number. The person sees the number and the whole text first. It can’t be taken back.',
        input: { device: DEVICE, to: S.text('The phone number, with its country code if you know it. Find it with contacts_find', 40), text: S.text('The whole message', 1600) }, required: ['to', 'text'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { android: 'messages' });
          gate.allowed(call, 'sms.send', dev);
          const to = number(a.to);
          if (!a.text.trim()) bad('text is empty');
          const who = await this.who(to, dev);
          await need(call, 'sms.send', dev, { title: `send a text from ${dev.name}`, detail: `To: ${to}${who}\n\n${quote(a.text)}`, always: `send any text to ${gate.agents.level(call.agent, 'sms.send', dev.id) === 'allow' ? 'anyone from this phone' : `${to} from this phone`}`, target: to });
          await P.messages.send(to, a.text, dev.id);
          return result({ sent: true, to });
        },
      },
      {
        name: 'contacts_find', title: 'Find a contact', reads: true, perms: ['contacts'],
        description: 'Contacts of an Android phone by a part of the name or number, with their numbers.',
        input: { device: DEVICE, query: S.text('A part of the name or number', 80), limit: LIMIT(20, 100), cursor: CURSOR }, required: ['query'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { android: 'contacts' });
          if (a.query.trim().length < 2) bad('query: at least 2 characters');
          await need(call, 'contacts', dev, { title: `look up a contact on ${dev.name}`, detail: `Looking for: ${quote(a.query)}`, always: 'look up any contact on this phone' });
          const p = this.page(await P.calls.contacts(a.query.trim(), dev.id), a, 20);
          return result({ device: dev.name, ...p, items: p.items.map((c) => ({ name: str(c.name, 200), numbers: (c.numbers || []).slice(0, 20).map((x) => ({ number: str(x.n, 60), label: str(x.label, 40) })) })) }, { outside: true });
        },
      },
      {
        name: 'calls_read', title: 'Read the call list', reads: true, perms: ['calls.log'],
        description: 'Recent calls of an Android phone, newest first: number, name, in, out or missed, time and length.',
        input: { device: DEVICE, missed: S.bool('Only missed calls'), limit: LIMIT(20, 100), cursor: CURSOR },
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { android: 'calls' });
          await need(call, 'calls.log', dev, { title: `see the call list of ${dev.name}`, always: 'see this phone’s call list' });
          const p = this.page((await P.calls.log(dev.id, 300)).filter((c) => !a.missed || c.type === 'missed'), a, 20);
          return result({ device: dev.name, ...p, items: p.items.map((c) => ({ number: str(c.number, 60), name: str(c.name, 200), type: str(c.type, 20), at: iso(c.at), seconds: Number(c.dur) || 0 })) }, { outside: true });
        },
      },
      {
        name: 'call', title: 'Call, answer or hang up', open: true, destroys: true, perms: ['calls.make'],
        description: 'Places a call from an Android phone, answers the one ringing, or hangs up. The person is asked every time.',
        input: { device: DEVICE, action: S.one('What to do', ['dial', 'answer', 'hang_up']), number: S.text('For dial', 40) }, required: ['action'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { android: 'calls' });
          gate.allowed(call, 'calls.make', dev);
          if (a.action === 'dial') {
            call.what = 'Call a number';
            if (!a.number) bad('number is needed to dial');
            const to = number(a.number);
            // Codes such as *21*…# change how the phone works (forwarding, SIM) rather than call someone.
            if (/[*#]/.test(to)) bad('Codes with * or # can’t be dialled by an agent');
            await need(call, 'calls.make', dev, { title: `call ${to} from ${dev.name}`, detail: `Call: ${to}${await this.who(to, dev)}` });
            await P.calls.dial(to, dev.id);
            return result({ dialled: to });
          }
          const answer = a.action === 'answer';
          call.what = answer ? 'Answer a call' : 'Hang up';
          await need(call, 'calls.make', dev, { title: answer ? `answer the call on ${dev.name}` : `hang up on ${dev.name}` });
          await (answer ? P.calls.answer(dev.id) : P.calls.hangup(dev.id));
          return result({ done: true });
        },
      },
      {
        name: 'photos_list', title: 'List photos', reads: true, perms: ['photos.read'],
        description: `Photos and videos of a phone, newest first: id, name, time, size. With thumbnails, small pictures of up to ${THUMBS} of them too, so you can see what they show.`,
        input: { device: DEVICE, kind: S.one('all if left out', ['all', 'photos', 'videos', 'screenshots']), thumbnails: S.bool('With small pictures'), limit: LIMIT(12, 100), cursor: CURSOR },
        run: async (a, call) => {
          const dev = this.pick(call, a.device);
          if (a.cursor !== undefined && !/^\d{1,16}:\d{1,18}$/.test(a.cursor)) bad('cursor: next_cursor as it was given');
          await need(call, 'photos.read', dev, { title: `see photos on ${dev.name}`, always: 'see this phone’s photos' });
          const n = Math.min(a.limit || 12, a.thumbnails ? THUMBS : 100);
          const l = await P.photos.list({ kind: a.kind || 'all', n, before: a.cursor || '' }, dev.id);
          const items = l.items.slice(0, n).map((x) => {
            const k = `${dev.id}/${x.id}`;
            this.photos.delete(k);
            this.photos.set(k, { name: line(x.name, 200), size: Number(x.size) || 0, at: Number(x.at) || 0, video: !!x.video });
            if (this.photos.size > KNOWN) this.photos.delete(this.photos.keys().next().value);
            return { id: String(x.id), name: str(x.name, 200), kind: x.video ? 'video' : 'photo', at: iso(x.at), bytes: Number(x.size) || 0, width: x.w, height: x.h, ...(x.video ? { seconds: Math.round((Number(x.dur) || 0) / 1000) } : {}), album: str(x.album, 100) };
          });
          const blocks = [];
          if (a.thumbnails) {
            for (const [i, x] of items.entries()) {
              gate.check(call);
              call.progress(`Picture ${i + 1} of ${items.length}`, i + 1, items.length);
              const data = await P.photos.thumb(x.id, dev.id).catch(() => '');
              if (/^[A-Za-z0-9+/]+=*$/.test(data) && data.length < 400000) blocks.push({ type: 'text', text: `Photo ${x.id}:` }, { type: 'image', data, mimeType: 'image/jpeg' });
            }
          }
          const next = l.more && /^\d{1,16}:\d{1,18}$/.test(l.next || '') ? { next_cursor: l.next } : {};
          return result({ device: dev.name, items, ...next }, { outside: true, blocks });
        },
      },
      {
        name: 'photos_save', title: 'Save photos here', same: true, perms: ['photos.save'],
        description: 'Copies photos or videos from a phone into TwinDesk’s folder of received files on this computer, and waits until they are here. Gives their paths. Ids from photos_list.',
        input: { device: DEVICE, ids: S.list('Ids from photos_list', 100, 20) }, required: ['ids'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device);
          gate.allowed(call, 'photos.save', dev);
          const { ids, known } = this.known(dev, a.ids);
          await need(call, 'photos.save', dev, { title: `save ${count(ids.length, 'photo')} from ${dev.name}`, body: 'They are copied to this computer.', detail: known.map(photoLine).join('\n'), always: 'copy photos from this phone to this computer' });
          return this.saved(call, dev, known.map((x) => x.name), () => P.photos.save(ids, dev.id));
        },
      },
      {
        name: 'files_list', title: 'List phone files', reads: true, perms: ['files.read'],
        description: 'What is in a folder of a phone’s storage, such as “Download”: names, sizes, times. Only in the folders the person chose for you; without path, those folders.',
        input: { device: DEVICE, path: S.text('The folder, from the top of the storage: “Download/Invoices”', 1000), limit: LIMIT(100, 500), cursor: CURSOR },
        run: async (a, call) => {
          const dev = this.pick(call, a.device);
          gate.allowed(call, 'files.read', dev);
          const given = phonePath(a.path || '');
          if (!given && !call.agent.folders.includes('')) return result({ device: dev.name, folders: call.agent.folders });
          const dir = folders(call, given);
          await need(call, 'files.read', dev, { title: `see files on ${dev.name}`, detail: `Folder: ${plain(dir) || 'the whole storage'}`, always: `see and save files of this phone in: ${line(call.agent.folders.map((f) => f || 'the whole storage').join(', '), 300)}` });
          const l = await P.files.list(dir, dev.id);
          const p = this.page(l.items || [], a, 100);
          return result({ device: dev.name, path: dir, free_bytes: l.free, ...p, items: p.items.map((x) => ({ name: str(x.name, 255), folder: !!x.dir, bytes: Number(x.size) || 0, at: iso(x.at), ...(x.dir && Number.isFinite(x.n) ? { items: x.n } : {}) })) }, { outside: true });
        },
      },
      {
        name: 'files_save', title: 'Save phone files here', same: true, perms: ['files.read'],
        description: 'Copies files from a phone into TwinDesk’s folder of received files on this computer, and waits until they are here. Gives their paths, and the text of one small text file.',
        input: { device: DEVICE, paths: S.list('Full paths on the phone: “Download/a.pdf”', 50) }, required: ['paths'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device);
          gate.allowed(call, 'files.read', dev, { change: true });
          const paths = [...new Set(a.paths.map((p) => inside(call, phonePath(p))))];
          const lines = [];
          for (const p of paths) { const x = await stat(dev, p); if (x.dir) bad(`“${line(p, 200)}” is a folder. Give the files in it`); lines.push(`${plain(p)}  ${size(Number(x.size))}`); }
          await need(call, 'files.read', dev, { change: true, title: `save ${count(paths.length, 'file')} from ${dev.name}`, body: 'They are copied to this computer.', detail: lines.join('\n'), always: `see and save files of this phone in: ${line(call.agent.folders.map((f) => f || 'the whole storage').join(', '), 300)}` });
          return this.saved(call, dev, paths.map((p) => p.split('/').pop()), () => P.files.save(paths, dev.id));
        },
      },
      {
        name: 'files_change', title: 'Rename or make a folder on a phone', perms: ['files.write'],
        description: 'Renames a file or folder of a phone, or makes a folder there. To put a file on a phone use send_files with folder.',
        input: { device: DEVICE, action: S.one('What to do', ['rename', 'make_folder']), path: S.text('For rename: the file. For make_folder: the folder it goes in', 1000), name: S.text('The new name, without a path', 200) }, required: ['action', 'path', 'name'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device);
          gate.allowed(call, 'files.write', dev);
          const name = a.name.trim();
          // eslint-disable-next-line no-control-regex
          if (!name || /[/\\\u0000-\u001f]/.test(name) || /^\.{1,2}$/.test(name)) bad('name: a name, without a path');
          if (a.action === 'rename') {
            call.what = 'Rename a phone’s file';
            const p = inside(call, phonePath(a.path));
            await stat(dev, p);
            await need(call, 'files.write', dev, { title: `rename a file on ${dev.name}`, detail: `${plain(p)}\nbecomes: ${plain(name)}`, always: 'rename and make folders in the folders you chose, on this phone', target: 'tidy' });
            await P.files.rename(p, name, dev.id);
          } else {
            call.what = 'Make a folder on a phone';
            const p = folders(call, phonePath(a.path));
            await need(call, 'files.write', dev, { title: `make a folder on ${dev.name}`, detail: plain(`${p}/${name}`), always: 'rename and make folders in the folders you chose, on this phone', target: 'tidy' });
            await P.files.mkdir(p, name, dev.id);
          }
          return result({ done: true });
        },
      },
      {
        name: 'delete_from_phone', title: 'Delete from a phone', destroys: true, perms: ['photos.delete', 'files.delete'],
        description: 'Deletes photos (ids from photos_list) or files and folders (paths) from a phone. The person is asked every time, and Android may ask on the phone as well. It can’t be undone here.',
        input: { device: DEVICE, photos: S.list('Ids from photos_list', 50, 20), files: S.list('Full paths on the phone', 50) },
        run: async (a, call) => {
          const dev = this.pick(call, a.device);
          if (!a.photos === !a.files) bad('Give photos or files, one of the two');
          if (a.photos) {
            call.what = 'Delete photos';
            gate.allowed(call, 'photos.delete', dev);
            const { ids, known } = this.known(dev, a.photos);
            await need(call, 'photos.delete', dev, { title: `delete ${count(ids.length, 'photo')} from ${dev.name}`, detail: known.map(photoLine).join('\n') });
            const r = await P.photos.delete(ids, dev.id);
            for (const id of r.gone) this.photos.delete(`${dev.id}/${id}`);
            return result({ deleted: r.gone.length, failed: r.failed, ...(r.confirm ? { note: 'The phone is asking the person to confirm it' } : {}) });
          }
          call.what = 'Delete files';
          gate.allowed(call, 'files.delete', dev);
          const paths = [...new Set(a.files.map((p) => inside(call, phonePath(p))))];
          const parent = (p) => p.split('/').slice(0, -1).join('/');
          if (new Set(paths.map(parent)).size > 1) bad('Files of one folder at a time');
          const lines = [];
          for (const p of paths) { const x = await stat(dev, p); lines.push(x.dir ? `${plain(p)}  (a folder, with everything in it${Number.isFinite(x.n) ? `: ${count(x.n, 'item')}` : ''})` : `${plain(p)}  ${size(Number(x.size))}`); }
          await need(call, 'files.delete', dev, { title: `delete ${count(paths.length, 'file')} from ${dev.name}`, detail: lines.join('\n') });
          await P.files.delete(paths, dev.id);
          return result({ deleted: paths.length });
        },
      },
      {
        name: 'send_files', title: 'Send files to a device', perms: ['send'],
        description: 'Sends files of this computer to a phone or another computer. Only files in folders the person chose for you. With folder, they go into that folder of the phone.',
        input: { device: DEVICE, paths: S.list('Full paths on this computer', 50, 2000), folder: S.text('A folder of the phone: “Download”', 1000) }, required: ['paths'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device, { phones: a.folder !== undefined || a.device === undefined });
          gate.allowed(call, 'send', dev);
          let into = null;
          if (a.folder !== undefined) { gate.allowed(call, 'files.write', dev); into = folders(call, phonePath(a.folder)); }
          const files = [...new Set(a.paths)].map((p) => localFile(p, call.agent.local));
          const from = [...new Set(files.map((f) => f.folder))].sort().join(' | ');
          await need(call, 'send', dev, {
            title: `send ${count(files.length, 'file')} to ${dev.name}`, body: into === null ? '' : `Into the folder “${plain(into) || 'the top of the storage'}” of the phone.`,
            detail: `${files.map((f) => `${plain(f.path)}  ${size(f.size)}`).join('\n')}\n\n${size(files.reduce((n, f) => n + f.size, 0))} in all, to ${dev.name}`,
            always: `send any file ${gate.agents.level(call.agent, 'send', dev.id) === 'allow' ? 'of the folders you chose' : `in ${line(from, 200)}`} to ${dev.name}`, target: `${from} > ${into === null ? '' : `/${into}`}`,
          });
          // The very files that were shown, unchanged.
          for (const f of files) { const x = localFile(f.path, call.agent.local); if (x.path !== f.path || x.size !== f.size || x.at !== f.at) bad(`${line(f.path, 200)} changed meanwhile. Nothing was sent`); }
          const list = files.map((f) => f.path);
          await (into === null ? ctx.control.send(list, dev.id) : P.files.upload(into, list, dev.id));
          return result({ sending: list.length, to: dev.name });
        },
      },
      {
        name: 'clipboard_read', title: 'Read the clipboard', reads: true, open: true, perms: ['clip.read'],
        description: 'The text copied on this computer.',
        input: {},
        run: async (_a, call) => {
          await need(call, 'clip.read', null, { title: 'read what you copied', always: 'read what you copy on this computer, whenever it wants' });
          const t = String(await ctx.control.clipboard.get());
          return result({ text: this.text(call, t.slice(0, 5000)), ...(t.length > 5000 ? { cut_from_characters: t.length } : {}) }, { outside: true });
        },
      },
      {
        name: 'clipboard_write', title: 'Put text on a clipboard', same: true, perms: ['clip.write'],
        description: 'Puts text on this computer’s clipboard, or with device on that phone’s or computer’s.',
        input: { text: S.text('The text', 7000), device: S.text('Name or id of a device; this computer if left out', 100) }, required: ['text'],
        run: async (a, call) => {
          const dev = a.device === undefined ? null : this.pick(call, a.device, { phones: false });
          if (!a.text) bad('text is empty');
          await need(call, 'clip.write', dev, { title: `change the clipboard of ${dev ? dev.name : 'this computer'}`, detail: quote(a.text), always: `put text on the clipboard of ${dev ? dev.name : 'this computer'}` });
          if (dev) await ctx.control.clipboard.send(dev.id, a.text); else ctx.control.clipboard.set(a.text);
          return result({ done: true });
        },
      },
      {
        name: 'media', title: 'Media on a phone', open: true, perms: ['media'],
        description: 'What a phone is playing, or play, pause, next, previous and seek.',
        input: { device: DEVICE, action: S.one('state if left out', ['state', 'play', 'pause', 'next', 'prev', 'seek']), position_ms: S.int('For seek', 0, 1e9) },
        run: async (a, call) => {
          const dev = this.pick(call, a.device), act = a.action || 'state', change = act !== 'state';
          await need(call, 'media', dev, { change, title: change ? `control what ${dev.name} plays` : `see what ${dev.name} plays`, detail: change ? `Action: ${act}` : '', always: 'see and control what this phone plays' });
          if (change) { await P.media.act(act, { pos: a.position_ms || 0 }, dev.id); return result({ done: true }); }
          return result({ device: dev.name, playing: await P.media.state(dev.id) }, { outside: true });
        },
      },
      {
        name: 'phone_apps', title: 'Phone apps', perms: ['apps'],
        description: 'The apps on a phone, or opens one in a window on this computer (open: the app’s id).',
        input: { device: DEVICE, open: S.text('An app’s id, to open it', 200), search: S.text('A part of the name', 60), limit: LIMIT(100, 300), cursor: CURSOR },
        run: async (a, call) => {
          const dev = this.pick(call, a.device);
          const all = P.apps.list(dev.id);
          if (a.open !== undefined) {
            call.what = 'Open a phone app';
            gate.allowed(call, 'apps', dev, { change: true });
            const x = all.find((y) => y.id === a.open) || bad('No app with that id. List them first');
            await need(call, 'apps', dev, { change: true, title: `open an app of ${dev.name} here`, detail: `${plain(x.name)} (${plain(x.id)})`, always: 'list and open this phone’s apps' });
            await P.apps.open(x.id, dev.id);
            return result({ opened: x.id });
          }
          await need(call, 'apps', dev, { change: false, title: `see the apps on ${dev.name}`, always: 'list and open this phone’s apps' });
          const p = this.page(all.filter((x) => !a.search || String(x.name).toLowerCase().includes(a.search.toLowerCase())), a, 100);
          return result({ device: dev.name, ...p, items: p.items.map((x) => ({ id: str(x.id, 200), name: str(x.name, 100) })) }, { outside: true });
        },
      },
      {
        name: 'phone_control', title: 'Phone switches, ring and lock', same: true, perms: ['toggles'],
        description: 'Changes a phone’s switch (on: true or false), its media volume (value 0 to 100) or ringer (value normal, vibrate or silent), rings it to find it, or locks it. It can’t unlock a phone. See devices for how they are now.',
        input: { device: DEVICE, what: S.one('What to change', ['wifi', 'bluetooth', 'data', 'hotspot', 'torch', 'dnd', 'rotate', 'saver', 'volume', 'ringer', 'ring', 'stop_ringing', 'lock']), on: S.bool('For a switch'), value: S.text('For volume and ringer', 10) }, required: ['what'],
        run: async (a, call) => {
          const dev = this.pick(call, a.device), w = a.what;
          let v, say;
          if (w === 'volume') { if (!/^\d{1,3}$/.test(a.value || '') || Number(a.value) > 100) bad('value: 0 to 100'); v = Number(a.value) / 100; say = `Volume: ${Number(a.value)}`; } else if (w === 'ringer') {
            if (!['normal', 'vibrate', 'silent'].includes(a.value)) bad('value: normal, vibrate or silent');
            v = a.value; say = `Ringer: ${v}`;
          } else if (['ring', 'stop_ringing', 'lock'].includes(w)) say = { ring: 'Ring the phone', stop_ringing: 'Stop ringing', lock: 'Lock the phone' }[w];
          else { if (a.on === undefined) bad('on is needed: true or false'); v = a.on; say = `${LABEL[w]}: ${v ? 'on' : 'off'}`; }
          await need(call, 'toggles', dev, { title: `change something on ${dev.name}`, detail: say, always: w === 'lock' ? 'lock this phone' : 'change this phone’s switches, volume and ringer, and ring it', careful: w === 'lock', target: w === 'lock' ? 'lock' : 'switches' });
          if (w === 'lock') await P.lock(dev.id); else if (w === 'ring' || w === 'stop_ringing') await P.ring(w === 'ring', dev.id); else await P.toggles.set(w, v, dev.id);
          return result({ told: dev.name });
        },
      },
      {
        name: 'computer_actions', title: 'List actions of this computer', reads: true, perms: ['actions'],
        description: 'The actions TwinDesk can do on this computer (volume, brightness, windows, media, lock, open an app or website, run a script, press keys…) with the arguments each takes. Run one with computer_action.',
        input: { search: S.text('A part of the name or group', 60), limit: LIMIT(40, 150), cursor: CURSOR },
        run: async (a, call) => {
          gate.allowed(call, 'actions', null, { change: false });
          const q = (a.search || '').toLowerCase();
          const p = this.page(this.actions().filter((x) => x.ok && (!q || `${x.label} ${x.group} ${x.id}`.toLowerCase().includes(q))), a, 40);
          return result({ ...p, items: p.items.map((x) => ({ id: x.id, name: x.label, does: x.desc, args: Object.fromEntries((x.fields || []).map((f) => [f.key, f.type + (Number.isFinite(f.min) ? ` ${f.min}-${f.max}` : '')])), ...(ANY.test(x.id) ? { asks_every_time: true } : {}) })) });
        },
      },
      {
        name: 'computer_action', title: 'Run an action on this computer', destroys: true, open: true, perms: ['actions'],
        description: 'Runs one action from computer_actions on this computer. Scripts, keys, typing and opening things are asked every time.',
        input: { id: S.text('The action’s id', 60), args: { type: 'object', description: 'Its arguments, by name', properties: {} } }, required: ['id'],
        run: async (a, call) => {
          gate.allowed(call, 'actions', null);
          const x = this.actions().find((y) => y.id === a.id) || bad(`No action “${line(a.id)}”. See computer_actions`);
          if (!x.ok) bad(line(x.why, 300) || 'Not on this computer');
          const args = actionArgs(x, a.args || {});
          await need(call, 'actions', null, { title: `do something on this computer`, detail: `${plain(x.label)}${Object.entries(args).map(([k, v]) => `\n${plain(k)}: ${typeof v === 'string' ? quote(v) : v}`).join('')}`, always: gate.agents.level(call.agent, 'actions') === 'allow' ? 'do every action here but those that are always asked' : `do “${plain(x.label)}”`, never: ANY.test(x.id), target: x.id });
          const r = await ctx.actions.run({ id: x.id, args });
          return r && r.ok ? result({ done: true }) : bad(line(r && r.why, 300) || 'It didn’t work');
        },
      },
      {
        name: 'twindesk_settings', title: 'See TwinDesk’s settings', reads: true, perms: ['settings.read'],
        description: 'TwinDesk’s own settings on this computer: path, what it is, its value and choices; and layout, where the other computers are around this one.',
        input: { search: S.text('A part of the path or label', 60) },
        run: async (a, call) => {
          await need(call, 'settings.read', null, { title: 'see TwinDesk’s settings', always: 'see TwinDesk’s settings' });
          const q = (a.search || '').toLowerCase();
          let layout = null;
          try { layout = await ctx.control.layout.get(); } catch (_) { /* none here */ }
          return result({ items: ctx.control.list().filter((s) => !q || `${s.path} ${s.label}`.toLowerCase().includes(q)).map(({ offOnly, ...s }) => ({ ...s, ...(offOnly ? { note: 'can only be switched off' } : {}) })), layout });
        },
      },
      {
        name: 'twindesk_setting_change', title: 'Change a TwinDesk setting', same: true, perms: ['settings.write'],
        description: 'Changes one of TwinDesk’s settings (path and value from twindesk_settings), or its layout: path “layout” and value the whole layout as it was given, changed. Switches that let another device in can’t be switched on.',
        input: { path: S.text('The setting’s path, or “layout”', 60), value: { description: 'The new value' } }, required: ['path', 'value'],
        run: async (a, call) => {
          gate.allowed(call, 'settings.write', null);
          const lay = a.path === 'layout';
          const s = lay ? { label: 'Layout', value: await ctx.control.layout.get() } : ctx.control.list().find((x) => x.path === a.path) || bad(`No setting “${line(a.path)}”. See twindesk_settings`);
          if (lay ? !a.value || typeof a.value !== 'object' : !['string', 'number', 'boolean'].includes(typeof a.value)) bad(lay ? 'value: the layout, as twindesk_settings gives it' : 'value: true or false, a number, or one of its options');
          const show = (v) => plain(typeof v === 'object' ? JSON.stringify(v, null, 1) : String(v));
          await need(call, 'settings.write', null, { title: 'change a setting of TwinDesk', detail: `${plain(s.label)} (${plain(a.path)})\nnow: ${show(s.value)}\nto: ${show(a.value)}`, always: gate.agents.level(call.agent, 'settings.write') === 'allow' ? 'change any of TwinDesk’s settings' : `change “${plain(s.label)}”`, target: a.path });
          const r = await (lay ? ctx.control.layout.set(a.value) : ctx.control.set(a.path, a.value));
          return r && r.ok ? result({ done: true, value: r.value }) : bad(line(r && r.why, 300) || 'TwinDesk didn’t take it');
        },
      },
      {
        name: 'wait_for', title: 'Wait for something', reads: true, open: true, perms: ['sms.read', 'notifs.read', 'calls.log'],
        description: 'Waits until a phone gets a message or notification, or rings, and gives it. Better than reading again and again. Gives happened: false when nothing came in time.',
        input: { device: DEVICE, event: S.one('What to wait for', ['message', 'notification', 'call']), from: S.text('Only with this in the sender, name, title or app', 80), seconds: S.int('How long, 50 if left out', 5, 240) }, required: ['event'],
        run: async (a, call) => {
          const [perm, event, what] = { message: ['sms.read', 'sms', 'messages'], notification: ['notifs.read', 'notification', 'notifications'], call: ['calls.log', 'call.ringing', 'calls'] }[a.event];
          const dev = this.pick(call, a.device, { android: what });
          call.what = `Wait for ${what}`;
          await need(call, perm, dev, { title: `wait for new ${what} on ${dev.name}`, always: { message: 'read all of this phone’s messages', notification: 'read this phone’s notifications', call: 'see this phone’s call list' }[a.event] });
          const why = ctx.events.why(event);
          if (why) bad(why);
          const q = (a.from || '').toLowerCase(), secs = a.seconds || 50;
          const x = await new Promise((resolve) => {
            const ends = [];
            const end = (v) => { for (const f of ends.splice(0)) f(); call.signal.removeEventListener('abort', gone); resolve(v); };
            const gone = () => end(null);
            call.signal.addEventListener('abort', gone);
            ends.push(ctx.events.on(event, (e) => { if (e.device === dev.id && (!q || `${e.from || ''} ${e.name || ''} ${e.number || ''} ${e.title || ''} ${e.appName || ''}`.toLowerCase().includes(q))) end(e); }));
            ends.push(ctx.after(secs * 1000, gone));
            ends.push(ctx.every(15000, () => call.progress(`Waiting for new ${what}`)));
          });
          gate.allowed(call, perm, dev); // switched off or paused meanwhile
          if (!x) return result({ happened: false, waited_seconds: secs });
          const around = `${x.appName || ''} ${x.title || ''} ${x.from || ''} ${x.name || ''}`;
          return result({ happened: true, device: dev.name, ...(a.event === 'call' ? { number: x.number, name: x.name } : a.event === 'message' ? { conversation: x.thread, from: x.from, name: x.name, text: this.text(call, x.text, around) } : { id: x.id, app: x.appName, title: this.text(call, x.title, x.text), text: this.text(call, x.text, around), can_reply: x.reply }), at: iso(x.at || Date.now()) }, { outside: true });
        },
      },
    ];
  }

  // ---- the parts they share ----

  // The name the phone itself has for a number, for the person's eyes only. Never something the agent said.
  async who(to, dev) {
    const tail = to.replace(/\D/g, '').slice(-8);
    if (tail.length < 6) return '';
    let timer = null;
    const none = new Promise((r) => { timer = this.ctx.after(2500, () => r([])); });
    const found = await Promise.race([Promise.resolve().then(() => this.ctx.phone.calls.contacts(tail, dev.id)).catch(() => []), none]);
    timer();
    const c = (found || []).find((x) => (x.numbers || []).some((n) => String(n.n).replace(/\D/g, '').endsWith(tail)));
    return c ? `\nIn the phone’s contacts: ${line(c.name, 100)}` : '\nNot found in the phone’s contacts';
  }

  // Only photos this server has listed: their names are known, so the person can be told which they are.
  known(dev, list) {
    const ids = [...new Set(list)], known = ids.map((id) => this.photos.get(`${dev.id}/${id}`));
    const i = known.findIndex((x) => !x);
    return i < 0 ? { ids, known } : bad(`“${line(ids[i])}” isn’t an id from photos_list on ${dev.name}. List them first`);
  }

  async saved(call, dev, names, ask) {
    call.progress(`Asking ${dev.name} for the files`);
    const got = await this.arrive(call, dev, names, ask);
    this.gate.check(call);
    if (!got) return result({ saved: 0, note: `Nothing arrived from ${dev.name} within 10 minutes. It may still come: the person can look in TwinDesk’s received files.` });
    const files = this.keep(call, got.paths);
    const links = files.slice(0, 20).map((f) => ({ type: 'resource_link', uri: f.uri, name: path.basename(f.path) }));
    const text = files.length === 1 ? this._text(files[0].path, INLINE_MAX) : null;
    return result({ saved: files.length, asked_for: names.length, ...(got.complete ? {} : { note: 'Not all of them arrived' }), files, ...(text === null ? {} : { text }) }, { outside: true, blocks: links });
  }

  // The Deck's actions, without the phones' (those have tools and permissions of their own) and without several in one.
  actions() { return this.ctx.actions.catalog().filter((x) => !x.id.startsWith('phone.') && x.id !== 'macro' && x.id !== 'clip.send'); }
}

const LABEL = { wifi: 'Wi-Fi', bluetooth: 'Bluetooth', data: 'Mobile data', hotspot: 'Hotspot', torch: 'Torch', dnd: 'Do Not Disturb', rotate: 'Auto-rotate', saver: 'Battery saver' };
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
const photoLine = (x) => `${x.video ? 'Video' : 'Photo'}: ${x.name || 'no name'}  ${[iso(x.at).slice(0, 16).replace('T', ' '), size(x.size)].filter(Boolean).join('  ')}`;

function number(v) {
  const s = v.trim();
  if (!/^\+?[\d\s().*#-]{2,40}$/.test(s) || !/\d{2}/.test(s.replace(/[\s().-]/g, ''))) bad('Give a phone number, digits only. Find it with contacts_find');
  return s.replace(/[\s().-]/g, '');
}

// The arguments an action takes, each of its kind; anything else is an error rather than dropped.
function actionArgs(x, given) {
  const fields = x.fields || [], out = {};
  for (const [k, v] of Object.entries(given)) {
    const f = fields.find((y) => y.key === k);
    if (!f) bad(`${x.id} takes no “${line(k)}”. It takes: ${fields.map((y) => y.key).join(', ') || 'nothing'}`);
    if (f.type === 'number') { if (!Number.isFinite(v) || (Number.isFinite(f.min) && v < f.min) || (Number.isFinite(f.max) && v > f.max)) bad(`${k}: a number${Number.isFinite(f.min) ? ` from ${f.min} to ${f.max}` : ''}`); out[k] = v; } else if (f.type === 'switch') { if (typeof v !== 'boolean') bad(`${k}: true or false`); out[k] = v; } else {
      if (typeof v !== 'string' || !v || v.length > 5000) bad(`${k}: text`);
      out[k] = f.type === 'path' ? localPath(v) : v;
    }
  }
  if (x.id === 'url') { let u = null; try { u = new URL(out.url); } catch (_) { /* said below */ } if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password) bad('url: a web address starting with https:// or http://'); out.url = u.href; }
  return out;
}

module.exports = { Tools, wrong, ANY };
