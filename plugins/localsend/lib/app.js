// TwinDesk plugins. GPL-3.0, see LICENSE.
// The plugin itself: what is on and when, the devices, the favourites, the transfers and its page.
// On the network only while there's a reason: receiving is on, the page can be seen, or files are shared by link.
//   start(ctx, net)   net: where it listens (the tests' is this computer alone)
'use strict';

const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Proto = require('./proto.js');
const Cert = require('./cert.js');
const { Client } = require('./client.js');
const { Discovery, contact, networks } = require('./discovery.js');
const { Receiver, PinGate } = require('./server.js');
const { sweep } = require('./save.js');
const { collect, Transfer } = require('./send.js');
const { Share, LIFE } = require('./share.js');

const LOOK = 15 * 1000; // whether the page is still seen, while it's open (net.look, net.wait: the tests')
const NETS = 60 * 1000; // whether there's another network, while receiving is on
const ASK_MS = 2 * 60 * 1000;
const MAX_HISTORY = 50;
const MAX_MESSAGES = 20;
const MAX_DEVICES = 100;
const { human, count } = Proto;

const NET = { bind: '0.0.0.0', ports: (p) => [...Array.from({ length: 10 }, (_, i) => p + i), 0], udp: { bind: '0.0.0.0', port: Proto.PORT, group: Proto.GROUP, nets: networks }, share: '0.0.0.0' };

function start(ctx, net = NET) {
  const file = path.join(ctx.dataDir(), 'state.json');
  const st = { favourites: [], history: [], folder: '' };
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof v.folder === 'string') st.folder = v.folder;
    if (Array.isArray(v.favourites)) st.favourites = v.favourites.filter((f) => f && f.id && f.host && f.port);
    if (Array.isArray(v.history)) st.history = v.history.slice(0, MAX_HISTORY);
  } catch (_) { /* the first time */ }
  const save = () => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(st), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };

  let me = null; // the certificate, once something needs it
  const identity = () => (me ||= Cert.identity({ get: () => ctx.secret.get('identity'), set: (t) => ctx.secret.set('identity', t) }));
  let up = null; // {server, port, discovery}
  let problem = '';
  let open = false; // the page can be seen
  let looked = 0;
  let share = null; // {on: Share, server, urls, timer}
  let ask = null; // the request being asked about
  let search = '';
  let note = ''; // what the last press came to
  const devices = new Map(); // key → device
  const chosen = new Set(); // 'd:key' | 'f:id'
  const picked = { files: [], skipped: 0, text: '' };
  let transfers = [];
  const messages = [];
  let pin = ctx.secret.get('pin') || '';
  let settings = ctx.settings();
  let off = false; // the plugin stopped

  const name = () => Proto.line(settings.name, 40) || Proto.line(ctx.system.name(), 40) || 'TwinDesk';
  const hello = () => ({
    alias: name(), version: Proto.VERSION, deviceModel: { win: 'Windows', mac: 'macOS', linux: 'Linux' }[ctx.system.os] || null, deviceType: 'desktop',
    fingerprint: identity().fp, port: up ? up.port : settings.port, protocol: 'https', download: !!share,
  });

  // ---- drawing: at once when something happens, once a second while something moves and can be seen ----
  let soon = null, moving = null;
  function draw() {
    if (off) return;
    soon ||= ctx.after(50, () => { soon = null; ctx.ui.refresh(); });
    const busy = open && (transfers.some((t) => t.active) || !!receiver.session);
    if (busy && !moving) moving = ctx.every(1000, () => ctx.ui.refresh());
    if (!busy && moving) { moving(); moving = null; }
  }

  // ---- the folder ----
  const isDir = (d) => { try { return path.isAbsolute(d) && fs.statSync(d).isDirectory(); } catch (_) { return false; } };
  const received = () => (ctx.receivedFolder && ctx.receivedFolder()) || path.join(os.homedir(), 'Downloads');
  const folder = () => (st.folder && isDir(st.folder) ? st.folder : received());

  // ---- history ----
  function remember(h) { st.history.unshift({ at: Date.now(), ...h }); st.history.length = Math.min(st.history.length, MAX_HISTORY); save(); }

  // ---- devices and favourites ----
  const keyOf = (d) => (d.fp ? `${d.protocol}:${d.fp}` : `${d.host}:${d.port}`);
  function seen(d) {
    if (d.fp && me && d.fp === me.fp) return;
    const key = keyOf(d);
    devices.delete(key);
    devices.set(key, { ...d, key, at: Date.now() });
    if (devices.size > MAX_DEVICES) { const k = devices.keys().next().value; devices.delete(k); chosen.delete(`d:${k}`); }
    draw();
  }
  const favOf = (fp) => (fp ? st.favourites.find((f) => f.protocol === 'https' && f.fp === fp) : null);
  const nearby = () => [...devices.values()].filter((d) => !(d.protocol === 'https' ? favOf(d.fp) : st.favourites.some((f) => f.protocol === 'http' && f.host === d.host && f.port === d.port)));
  function routesOf(key) {
    const id = key.slice(2);
    if (key.startsWith('d:')) { const d = devices.get(id); return d ? { name: d.alias, v1: Proto.isV1(d), routes: [{ host: d.host, port: d.port, protocol: d.protocol, fp: d.protocol === 'https' ? d.fp : '' }] } : null; }
    const f = st.favourites.find((x) => x.id === id);
    if (!f) return null;
    const stored = { host: f.host, port: f.port, protocol: f.protocol, fp: f.protocol === 'https' ? f.fp : '' };
    const now = f.protocol === 'https' && devices.get(`https:${f.fp}`); // where it is today; its certificate has to be the same
    const other = now && (now.host !== f.host || now.port !== f.port) ? [{ ...stored, host: now.host, port: now.port }] : [];
    return { name: f.name, fav: f, v1: f.v1, routes: [...other, stored] };
  }

  // ---- receiving ----
  const receiver = new Receiver({
    on: () => settings.receive, pin: () => pin, dir: folder, me: hello, seen, log: ctx.log, share: () => share && share.on,
    changed: draw,
    ask: question,
    message: (who, text) => {
      messages.unshift({ id: crypto.randomUUID(), who: who.alias, text, at: Date.now(), link: Proto.link(text) });
      messages.length = Math.min(messages.length, MAX_MESSAGES);
      if (ctx.notify) ctx.notify(`Text from ${who.alias}`, 'It’s on the LocalSend page.');
      draw();
    },
    cancelled: (session, ip) => { const t = transfers.find((x) => x.state === 'sending' && x.session === session && x.route.host === ip); if (t) t.cancel(true); return !!t; },
    done: (s) => {
      const n = s.paths.length, all = s.files.size;
      const how = { done: 'Received', cancelled: 'Stopped by the sender', stopped: 'Stopped', failed: 'Not complete' }[s.state];
      const bad = [...s.files.values()].find((f) => f.why && f.state === 'failed');
      remember({ dir: 'in', who: s.who.alias, what: n === 1 ? path.basename(s.paths[0]) : count(all), how: s.state === 'done' ? how : `${how}, ${n} of ${all} saved${s.state === 'failed' && bad ? `. ${bad.why}` : ''}`, ok: s.state === 'done', bytes: s.got });
      const dir = s.saver.dir;
      if (n && ctx.notify) ctx.notify(`${n === 1 ? path.basename(s.paths[0]) : count(n)} from ${s.who.alias}`, s.state === 'done' ? 'Received with LocalSend' : how, () => { if (ctx.open) ctx.open(dir); });
    },
  });

  // Whether an address really is the favourite it says: its certificate, asked for there. Its name and fingerprint in a
  // request prove nothing, anyone on the network can hear them.
  async function proven(who, ip, fav) {
    const c = new Client({ host: ip, port: who.port, protocol: 'https', fp: fav.fp, connectMs: 3000 });
    try { await c.request('GET', '/api/localsend/v2/info', { idle: 3000 }); return 'yes'; } catch (e) { return e.code === 'FINGERPRINT' ? 'no' : 'unknown'; } finally { c.close(); }
  }

  async function question(r) {
    const says = favOf(r.who.fp);
    const proof = says ? await proven(r.who, r.ip, says) : '';
    if (r.gone.aborted) return null;
    if (r.why) {
      remember({ dir: 'in', who: r.who.alias, what: count(r.files.length), how: `${r.why} for ${human(r.total)}`, ok: false });
      if (ctx.notify) ctx.notify(`${r.who.alias} can’t send that`, `Not enough space for ${human(r.total)}`);
      draw();
      return null;
    }
    if (proof === 'yes' && says.auto) return { ids: r.files.map((f) => f.id) };
    return new Promise((resolve) => {
      const a = ask = {
        ...r, id: crypto.randomUUID(), at: Date.now(), no: new Set(),
        proof: proof === 'yes' ? `This is your favourite ${says.name}.` : proof === 'no' ? `It says it’s your favourite ${says.name}, but its key is another one. Don’t accept unless you know why.` : proof ? `It says it’s your favourite ${says.name}. That couldn’t be checked.` : '',
        bad: proof === 'no',
      };
      const end = (v) => {
        if (ask !== a) return;
        ask = null;
        stopTimer();
        r.gone.removeEventListener('abort', away);
        if (a.win) a.win.close();
        resolve(v);
        draw();
      };
      const away = () => end(null);
      a.end = end;
      const stopTimer = ctx.after(ASK_MS, away);
      r.gone.addEventListener('abort', away, { once: true });
      try {
        a.win = ctx.window.open({ html: 'ui/request.html', width: 480, height: Math.min(520, 270 + 34 * Math.min(r.files.length, 7)), onTop: true });
        a.win.on('closed', () => { a.win = null; if (ask === a) end(null); }); // closing it is Decline
      } catch (e) { ctx.log(`window: ${e.message}`); if (ctx.notify) ctx.notify(`${r.who.alias} wants to send ${count(r.files.length)}`, 'Answer on the LocalSend page.'); }
      draw();
    });
  }
  const theAsk = (id) => { if (!ask || ask.id !== id) throw new Error('That request is over'); return ask; };
  // What its window shows.
  ctx.state(() => (ask ? { id: ask.id, who: ask.who.alias, model: ask.who.model, ip: ask.ip, proof: ask.proof, bad: ask.bad, total: ask.total, folder: folder(), files: ask.files.slice(0, 1000).map((f) => ({ id: f.id, name: Proto.safePath(f.name).join('/'), size: f.size, on: !ask.no.has(f.id) })), more: Math.max(0, ask.files.length - 1000) } : null));
  ctx.handle('accept', ({ id, no }) => {
    const a = theAsk(id);
    if (Date.now() - a.at < (net.guard ?? 500)) return; // a press meant for what was there before
    const not = Array.isArray(no) ? new Set(no) : a.no;
    const ids = a.files.map((f) => f.id).filter((x) => !not.has(x));
    if (!ids.length) throw new Error('Choose a file first');
    a.end({ ids });
  });
  ctx.handle('decline', ({ id }) => theAsk(id).end(null));
  ctx.handle('want', ({ id, file: f, value }) => { const a = theAsk(id); if (value) a.no.delete(f); else a.no.add(f); draw(); });

  // ---- on the network, or not ----
  const listen = (server, ports, host) => new Promise((resolve, reject) => {
    const next = (i) => {
      const no = (e) => { if (['EADDRINUSE', 'EACCES'].includes(e.code) && i + 1 < ports.length) next(i + 1); else reject(e); };
      server.once('error', no);
      server.listen(ports[i], host, () => { server.removeListener('error', no); server.on('error', (e) => ctx.log(e.message)); resolve(server.address().port); });
    };
    next(0);
  });
  async function on() {
    const { key, cert } = identity();
    const server = https.createServer({ key, cert, handshakeTimeout: 10000, requestTimeout: 0, headersTimeout: 15000 }, (req, res) => receiver.handle(req, res));
    server.maxConnections = 64;
    server.on('tlsClientError', () => {});
    let port = 0;
    problem = '';
    try { port = await listen(server, net.ports(settings.port), net.bind); } catch (e) { problem = `This computer can’t be reached: ${e.code || e.message}`; }
    const discovery = new Discovery({ udp: net.udp, me: hello, seen, answers: () => settings.receive && !!port, log: ctx.log });
    up = { server, port, discovery, asked: settings.port };
    await discovery.start();
    if (port && port !== settings.port && settings.port === Proto.PORT) problem = `Port ${settings.port} is taken, maybe by the LocalSend app on this computer. Using ${port}, which other devices are told. If one still can’t find this computer, close the LocalSend app here, then switch receiving off and on.`;
    else if (port && port !== settings.port) problem = `Port ${settings.port} is taken. Using ${port}.`;
    if (discovery.deaf) problem += `${problem ? ' ' : ''}Another program keeps UDP port 53317 to itself, so devices show up only after Search.`;
    if (port) discovery.announce();
  }
  async function down() {
    const u = up;
    up = null;
    receiver.stop();
    u.discovery.stop();
    await new Promise((r) => { u.server.close(r); u.server.closeAllConnections(); if (!u.port) r(); });
  }
  let turn = Promise.resolve();
  let nets = null;
  // One change at a time: what should be, whatever was asked meanwhile.
  function sync(again = false) {
    turn = turn.then(async () => {
      const want = !off && (open || settings.receive);
      if (up && (!want || again || up.asked !== settings.port)) await down();
      if (want && !up) await on();
      if (nets && !(want && settings.receive)) { nets(); nets = null; }
      if (!nets && want && settings.receive) nets = ctx.every(NETS, () => { if (up && up.discovery.join()) up.discovery.announce(); });
      draw();
    }).catch((e) => { ctx.log(e.stack || e.message); });
    return turn;
  }

  ctx.onSettings((s) => {
    const was = settings;
    settings = s;
    if (was.receive && !s.receive) receiver.stop();
    if (!was.receive && s.receive) sweep(folder());
    if (was.receive !== s.receive || was.port !== s.port || was.name !== s.name) sync().then(() => { if (up && was.port === s.port && s.receive) up.discovery.announce(); });
  });
  ctx.onStop(() => { off = true; if (ask) ask.end(null); for (const t of transfers) t.cancel(); endShare(); return sync(); });

  // The page asks for its cards only while it's seen; one that doesn't ask when told of news is closed.
  let look = null;
  function opened() {
    looked = Date.now();
    if (open) return;
    open = true;
    look = ctx.every(net.look || LOOK, () => {
      const at = Date.now();
      ctx.ui.refresh();
      ctx.after(net.wait || 3000, () => { if (looked < at && open) { open = false; look(); sync(); } });
    });
    sync();
  }

  // ---- sending ----
  function finished(t) {
    draw();
    if (t.active || t.state === 'pin' || t.state === 'key') return;
    if (t.fav && t.route && t.fav.protocol === 'https' && (t.fav.host !== t.route.host || t.fav.port !== t.route.port)) { t.fav.host = t.route.host; t.fav.port = t.route.port; save(); }
    remember({ dir: 'out', who: t.name, what: t.what.text ? 'Text' : t.files.length === 1 ? t.files[0].name : count(t.files.length), how: t.state === 'done' ? 'Sent' : t.why, ok: t.state === 'done', bytes: t.sent });
  }
  function send(key, what) {
    const to = routesOf(key);
    if (!to) return;
    const t = new Transfer({ key, name: to.name, fav: to.fav, v1: to.v1, routes: to.routes, me: hello, what, log: ctx.log, changed: draw });
    transfers.unshift(t);
    transfers = transfers.filter((x, i) => x.active || i < 20);
    t.run().then(() => finished(t));
  }
  const find = (id) => { const t = transfers.find((x) => x.id === id); if (!t) throw new Error('That transfer is over'); return t; };
  const again = (t) => { const to = routesOf(t.key); if (to) t.routes = to.routes; t.run().then(() => finished(t)); };

  const idle = () => { if (picked.busy) throw new Error('Still looking through the files'); };
  async function add(paths) {
    if (!paths.length) return;
    idle();
    picked.busy = true;
    draw();
    try {
      const r = await collect(paths);
      const had = new Set(picked.files.map((f) => f.abs));
      const fresh = r.files.filter((f) => !had.has(f.abs));
      if (picked.files.length + fresh.length > Proto.MAX_FILES) throw new Error(`At most ${Proto.MAX_FILES} files at once`);
      picked.files.push(...fresh);
      picked.skipped += r.skipped;
    } finally { picked.busy = false; draw(); }
  }
  ctx.handle('files', async () => add(await ctx.pickFiles()));
  ctx.handle('folders', async () => add(await ctx.pickFiles({ folders: true })));
  const setText = (v) => { const t = String(v || ''); if (Buffer.byteLength(t) > Proto.MAX_TEXT) throw new Error('That text is too long. Send it as a file.'); picked.text = t; draw(); };
  ctx.handle('text', ({ value }) => setText(value));
  ctx.handle('clip', async () => { const t = await ctx.clipboard.read(); if (!t) throw new Error('There’s no text on the clipboard'); setText(t); });
  ctx.handle('clear', () => { idle(); picked.files = []; picked.skipped = 0; picked.text = ''; draw(); });
  ctx.handle('choose', ({ key, value }) => { if (value) chosen.add(String(key)); else chosen.delete(String(key)); draw(); });
  ctx.handle('send', () => {
    idle();
    const keys = [...chosen].filter(routesOf);
    if (!keys.length) throw new Error('Choose a device first');
    if (!picked.files.length && !picked.text) throw new Error('Choose files or write a text first');
    for (const key of keys) {
      if (picked.files.length) send(key, { files: picked.files });
      if (picked.text) send(key, { text: picked.text });
    }
    picked.text = '';
    picked.files = [];
    picked.skipped = 0;
    draw();
  });
  ctx.handle('stop', ({ id }) => find(id).cancel());
  ctx.handle('retry', ({ id }) => { const t = find(id); if (!t.active) again(t); });
  ctx.handle('pin', ({ id, value }) => { const t = find(id); if (t.active || !value) return; t.pin = String(value).slice(0, 100); again(t); });
  ctx.handle('trust', ({ id }) => { // the person says the new key is right
    const t = find(id);
    if (t.state !== 'key' || !t.newKey) return;
    if (t.fav) { const auto = t.fav.auto; Object.assign(t.fav, { fp: t.newKey, auto: false }); if (auto) note = `${t.fav.name} is asked about again before its files are saved.`; save(); } else { const d = devices.get(t.key.slice(2)); if (d) { devices.delete(d.key); seen({ ...d, fp: t.newKey }); t.key = `d:https:${t.newKey}`; } }
    again(t);
  });
  ctx.handle('dismiss', ({ id }) => { transfers = transfers.filter((t) => t.active || (id && t.id !== id)); draw(); });
  ctx.handle('stopIn', () => receiver.cancel());

  // ---- devices ----
  ctx.handle('search', async () => {
    if (search) { if (up && up.discovery.scan) up.discovery.scan.abort(); return; }
    search = 'Searching…';
    const from = Date.now();
    draw();
    (async () => {
      await sync();
      if (!up) return;
      up.discovery.join();
      up.discovery.announce();
      await up.discovery.search(net.scanPort);
      await new Promise((r) => { ctx.after(Math.max(0, 3000 - (Date.now() - from)), r); }); // time for the announcement's answers
      for (const [k, d] of devices) if (d.at < from) { devices.delete(k); chosen.delete(`d:${k}`); } // gone since
    })().catch((e) => ctx.log(e.message)).finally(() => { search = ''; draw(); });
  });
  ctx.handle('add', async ({ value }) => {
    if (!String(value || '').trim()) return;
    const a = Proto.address(value);
    if (!a) throw new Error('Write an address like 192.168.1.20');
    let d;
    try { d = await contact({ ...a, me: hello() }); } catch (e) { throw new Error(e.code === 'NOTLS' ? 'There’s no LocalSend at that address' : 'No LocalSend answered at that address'); }
    if (d.fp === identity().fp) throw new Error('That’s this computer');
    seen(d);
    favourite(d);
  });
  function favourite(d) {
    if (d.protocol === 'https' && !favOf(d.fp) || d.protocol === 'http' && !st.favourites.some((f) => f.host === d.host && f.port === d.port)) {
      if (st.favourites.length >= 100) throw new Error('At most 100 favourites');
      st.favourites.push({ id: crypto.randomUUID(), name: d.alias, host: d.host, port: d.port, protocol: d.protocol, fp: d.fp, v1: Proto.isV1(d), auto: false });
      save();
    }
    if (chosen.delete(`d:${d.key || keyOf(d)}`)) chosen.add(`f:${st.favourites[st.favourites.length - 1].id}`);
    draw();
  }
  ctx.handle('keep', async ({ key }) => {
    const d = devices.get(String(key));
    if (!d) throw new Error('It isn’t there any more');
    if (d.protocol === 'http') return favourite(d);
    let now; // its certificate, from itself: a heard fingerprint isn't kept unseen
    try { now = await contact({ host: d.host, port: d.port, protocol: 'https', fp: d.fp, me: hello() }); } catch (e) { throw new Error(e.code === 'FINGERPRINT' ? 'Its key isn’t the one it announced. It wasn’t added.' : 'It doesn’t answer. Try again when LocalSend is open there.'); }
    return favourite(now);
  });
  const favById = (id) => { const f = st.favourites.find((x) => x.id === id); if (!f) throw new Error('It isn’t a favourite any more'); return f; };
  ctx.handle('auto', ({ id, on: yes }) => { const f = favById(id); f.auto = yes === true && f.protocol === 'https'; save(); draw(); });
  ctx.handle('forget', ({ id }) => { st.favourites = st.favourites.filter((f) => f.id !== id); chosen.delete(`f:${id}`); save(); draw(); });

  // ---- the rest of the page's controls ----
  ctx.handle('folder', async () => { const [d] = await ctx.pickFiles({ folders: true }); if (d) { st.folder = d; save(); draw(); } });
  ctx.handle('folderOwn', () => { st.folder = ''; save(); draw(); });
  ctx.handle('folderOpen', () => ctx.open(folder()));
  ctx.handle('setPin', ({ value }) => {
    const v = String(value || '').trim();
    if (v && !/^[\w-]{4,20}$/.test(v)) throw new Error('A PIN is 4 to 20 digits or letters');
    pin = v;
    ctx.secret.set('pin', v);
    draw();
  });
  const msg = (id) => { const m = messages.find((x) => x.id === id); if (!m) throw new Error('That text is gone'); return m; };
  ctx.handle('copy', ({ id }) => { ctx.clipboard.write(msg(id).text); note = 'Copied'; });
  ctx.handle('link', ({ id }) => { const m = msg(id); if (m.link) ctx.open(m.link); });
  ctx.handle('unread', ({ id }) => { const i = messages.findIndex((x) => x.id === id); if (id && i >= 0) messages.splice(i, 1); else if (!id) messages.length = 0; draw(); });
  ctx.handle('forgetAll', () => { st.history = []; save(); draw(); });

  // ---- a link for a browser ----
  function endShare() {
    if (!share) return;
    const s = share;
    share = null;
    s.timer();
    s.server.close();
    s.server.closeAllConnections();
    draw();
  }
  ctx.handle('share', async () => {
    idle();
    if (share) return;
    if (!picked.files.length) throw new Error('Choose files first');
    const on = new Share({ files: picked.files.slice(), pin: String(crypto.randomInt(100000, 1000000)), gate: new PinGate(), me: hello, changed: draw });
    const server = http.createServer({ requestTimeout: 0, headersTimeout: 15000 }, (req, res) => { try { on.page(req, res); } catch (_) { res.destroy(); } });
    server.maxConnections = 64;
    const port = await listen(server, [0], net.share);
    if (share || off) { server.close(); return; }
    share = { on, server, urls: net.udp.nets().map((n) => `http://${n.address}:${port}`), timer: ctx.after(LIFE, endShare) };
    draw();
  });
  ctx.handle('shareStop', endShare);
  ctx.handle('shareCopy', ({ url }) => { if (share && share.urls.includes(url)) ctx.clipboard.write(url); });

  // ---- the page ----
  const clock = (at) => new Date(at).toLocaleString(undefined, new Date(at).toDateString() === new Date().toDateString() ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' });
  function pace(x, done, total) {
    const now = Date.now();
    if (!x.tick || x.tick.done > done) x.tick = { at: now, done, speed: 0 };
    const dt = (now - x.tick.at) / 1000;
    if (dt >= 0.8) { const v = (done - x.tick.done) / dt; x.tick = { at: now, done, speed: x.tick.speed ? x.tick.speed * 0.6 + v * 0.4 : v }; }
    const s = x.tick.speed ? Math.round((total - done) / x.tick.speed) : 0;
    return `${total ? Math.floor((done / total) * 100) : 0}% of ${human(total)}${x.tick.speed ? `, ${human(x.tick.speed)}/s${s > 1 ? `, ${s < 90 ? `${s} s` : `${Math.round(s / 60)} min`} left` : ''}` : ''}`;
  }

  function cards() {
    opened();
    const out = [];
    if (ask) {
      const a = ask;
      const want = a.files.filter((f) => !a.no.has(f.id));
      out.push({
        title: `${a.who.alias} wants to send ${count(a.files.length)}`, note: a.proof ? { kind: a.bad ? 'bad' : '', text: a.proof } : null,
        rows: [{ label: `${count(want.length)}, ${human(want.reduce((n, f) => n + f.size, 0))}`, hint: `${a.ip}. Saved in ${folder()}`, buttons: [{ label: 'Decline', op: 'decline', args: { id: a.id } }, { label: 'Accept', op: 'accept', args: { id: a.id }, primary: true }] }],
        list: a.files.length > 1 ? a.files.slice(0, 1000).map((f) => ({ label: Proto.safePath(f.name).join('/'), hint: human(f.size), switch: { op: 'want', args: { id: a.id, file: f.id }, value: !a.no.has(f.id) } })) : undefined,
      });
    }

    const run = [];
    const s = receiver.session;
    if (s) run.push({ label: `From ${s.who.alias}`, hint: `${[...s.files.values()].filter((f) => f.state === 'done').length} of ${count(s.files.size)}`, value: pace(s, s.got, s.total), buttons: [{ label: 'Cancel', op: 'stopIn' }] });
    for (const t of transfers) {
      const what = t.what.text ? 'Text' : t.files.length === 1 ? t.files[0].name : count(t.files.length);
      const r = { label: `To ${t.name}`, hint: t.why ? `${what}. ${t.why}` : what };
      const args = { id: t.id };
      if (t.active) Object.assign(r, { value: { connecting: 'Connecting…', waiting: 'Waiting for an answer…' }[t.state] || pace(t, t.sent, t.total), buttons: [{ label: 'Cancel', op: 'stop', args }] });
      else if (t.state === 'done') Object.assign(r, { value: 'Sent', kind: 'good', buttons: [{ label: 'Clear', op: 'dismiss', args }] });
      else if (t.state === 'pin') Object.assign(r, { input: { op: 'pin', args, value: '', placeholder: 'PIN', max: 100, password: true }, buttons: [{ label: 'Clear', op: 'dismiss', args }] });
      else if (t.state === 'key') Object.assign(r, { value: 'Not sent', kind: 'bad', buttons: [{ label: 'Trust the new key', op: 'trust', args, danger: true, confirm: `Send to ${t.name} although its key changed? Do this only if you know why, for example because LocalSend was installed again there.` }, { label: 'Clear', op: 'dismiss', args }] });
      else Object.assign(r, { value: 'Not sent', kind: 'bad', buttons: [{ label: 'Retry', op: 'retry', args }, { label: 'Clear', op: 'dismiss', args }] });
      run.push(r);
    }
    if (run.length) out.push({ title: 'Transfers', rows: run });

    // What to send, and to whom.
    const keys = [...chosen].filter(routesOf);
    const total = picked.files.reduce((n, f) => n + f.size, 0);
    const what = [
      { label: picked.busy ? 'Looking through the files…' : picked.files.length ? `${picked.files.length === 1 ? picked.files[0].name : count(picked.files.length)}, ${human(total)}` : 'Files', hint: picked.skipped ? `${picked.skipped} left out: links, or they can't be read` : '', buttons: [{ label: 'Choose files', op: 'files' }, { label: 'Choose folder', op: 'folders' }] },
      { label: 'Text', input: { op: 'text', value: picked.text.slice(0, 4000), placeholder: 'A text or a link', max: 4000 }, buttons: ctx.clipboard ? [{ label: 'Use clipboard', op: 'clip' }] : [] },
    ];
    if (picked.text.length > 4000) { delete what[1].input; what[1].value = `${picked.text.length} letters`; }
    what.push({ label: keys.length ? `To ${keys.length === 1 ? routesOf(keys[0]).name : `${keys.length} devices`}` : 'Choose devices below', buttons: [...(picked.files.length || picked.text ? [{ label: 'Clear', op: 'clear' }] : []), { label: 'Send', op: 'send', primary: true }] });
    out.push({ title: 'Send', rows: what });

    const about = (d) => [d.model, d.host, d.protocol === 'http' ? 'not encrypted' : ''].filter(Boolean).join(', ');
    const near = nearby();
    out.push({
      title: 'Devices nearby', note: near.length || search ? null : { kind: '', text: 'None found yet. Open LocalSend on the other device, on the same network, then press Search.' },
      rows: [
        { label: search || 'Look for devices', hint: search ? '' : 'Asks every address on your network. Only when you press it.', buttons: [{ label: search ? 'Stop' : 'Search', op: 'search' }] },
        ...near.slice(0, 40).map((d) => ({ label: d.alias, hint: about(d), menu: [{ label: 'Add to favourites', op: 'keep', args: { key: d.key } }], switch: { op: 'choose', args: { key: `d:${d.key}` }, value: chosen.has(`d:${d.key}`) } })),
      ],
    });
    out.push({
      title: 'Favourites',
      rows: [
        ...st.favourites.slice(0, 48).map((f) => ({
          label: f.name, hint: `${about(f)}${f.auto ? '. Its files are saved without asking' : ''}`, switch: { op: 'choose', args: { key: `f:${f.id}` }, value: chosen.has(`f:${f.id}`) },
          menu: [
            ...(f.protocol === 'https' ? [f.auto ? { label: 'Ask before saving its files', op: 'auto', args: { id: f.id, on: false } } : { label: 'Save its files without asking', op: 'auto', args: { id: f.id, on: true }, confirm: `Save everything ${f.name} sends without asking you? Its key is checked each time.` }] : []),
            { label: 'Remove', op: 'forget', args: { id: f.id }, danger: true },
          ],
        })),
        { label: 'Add by address', hint: 'LocalSend has to be open there', input: { op: 'add', value: '', placeholder: '192.168.1.20', max: 260 } },
      ],
    });

    if (messages.length) {
      out.push({
        title: 'Texts received', rows: messages.map((m) => ({
          label: `${m.who}, ${clock(m.at)}`, hint: m.text.length > 300 ? `${m.text.slice(0, 280)}…` : m.text,
          buttons: [...(ctx.clipboard ? [{ label: 'Copy', op: 'copy', args: { id: m.id } }] : []), ...(m.link && ctx.open ? [{ label: 'Open link', op: 'link', args: { id: m.id }, confirm: `Open ${m.link.slice(0, 250)}?` }] : []), { label: 'Delete', op: 'unread', args: { id: m.id } }],
        })),
      });
    }

    const where = up && up.port ? `${net.udp.nets().map((n) => n.address).slice(0, 3).join(', ') || 'No network'}, port ${up.port}` : '';
    const wall = { win: 'allow TwinDesk in Windows Firewall for private networks', mac: 'allow incoming connections for TwinDesk in System Settings, Network, Firewall', linux: 'open the ports in your firewall' }[ctx.system.os];
    out.push({
      title: 'Receive', note: problem ? { kind: 'warn', text: problem } : note ? { kind: '', text: note } : null,
      rows: [
        { setting: 'receive' },
        { label: 'Save in', hint: folder(), buttons: [...(ctx.open ? [{ label: 'Open', op: 'folderOpen' }] : []), { label: 'Choose', op: 'folder' }, ...(st.folder ? [{ label: 'Same as TwinDesk', op: 'folderOwn' }] : [])] },
        { label: 'PIN', hint: 'Others have to write it before they can send. Empty: none.', input: { op: 'setPin', value: pin, placeholder: 'None', max: 20 } },
        { setting: 'name' }, { setting: 'port' },
        ...(where ? [{ label: 'This computer', hint: settings.receive ? '' : 'Others may list it while this page is open, but can’t send to it.', value: where }] : []),
        { label: 'Others can’t find this computer?', hint: `A firewall may be in the way: ${wall}, TCP port ${up && up.port ? up.port : settings.port} and UDP port 53317. TwinDesk doesn't change it for you. Guest and some public networks keep devices apart.` },
      ],
    });
    note = '';

    out.push({
      title: 'Share with a browser', note: share ? { kind: '', text: 'For a device without LocalSend. Not encrypted: others on the same network could read along. Ends after 30 minutes.' } : null,
      rows: share ? [
        ...share.urls.map((url) => ({ label: url, buttons: ctx.clipboard ? [{ label: 'Copy', op: 'shareCopy', args: { url } }] : [] })),
        { label: 'PIN', value: share.on.pin }, { label: `${count(share.on.files.size)}, downloaded ${share.on.downloads === 1 ? 'once' : `${share.on.downloads} times`}`, buttons: [{ label: 'Stop sharing', op: 'shareStop' }] },
      ] : [{ label: 'A link to the files chosen above', hint: 'For a device without LocalSend, on the same network', buttons: [{ label: 'Share', op: 'share' }] }],
    });

    if (st.history.length) {
      out.push({
        title: 'History', rows: [{ label: `The last ${st.history.length === 1 ? 'transfer' : `${st.history.length} transfers`}`, buttons: [{ label: 'Clear', op: 'forgetAll' }] }],
        list: st.history.map((h) => ({ label: `${h.dir === 'in' ? 'From' : 'To'} ${h.who}, ${clock(h.at)}`, hint: `${h.what}${h.ok && h.bytes ? `, ${human(h.bytes)}` : ''}`, value: h.how, kind: h.ok ? 'good' : 'bad' })),
      });
    }
    return out;
  }
  ctx.ui.page('main', cards);

  if (settings.receive) { sweep(folder()); sync(); }
}

module.exports = { start, NET };
