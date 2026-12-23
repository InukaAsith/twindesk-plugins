// TwinDesk plugins. GPL-3.0, see LICENSE.
// Checks, packs and lists the plugins (plugins/<id>/). No dependencies.
//   node tools/build.js check             every plugin's manifest and files (run on each pull request)
//   node tools/build.js pack              dist/<id>-<version>.tdplugin for versions index.json doesn't have yet
//   node tools/build.js index             index.json with them, signed (index.json.sig) with STORE_KEY (a PEM)
//                                         or the file in STORE_KEY_FILE
//   node tools/build.js keygen <file>     a new store key: the private one in <file>, the public one printed
// A published version never changes: a change needs a new version, and check says so.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const M = require('./plugin-model.js'); // a copy of TwinDesk's shared/plugin-model.js

const ROOT = process.env.STORE_ROOT || path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const INDEX = path.join(ROOT, 'index.json');
const RELEASES = process.env.STORE_RELEASES || 'https://github.com/InukaAsith/twindesk-plugins/releases/download';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const readIndex = () => (fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : { format: 1, serial: 0, plugins: [] });

function files(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isSymbolicLink()) throw new Error(`${r}: no links`);
    if (e.isDirectory()) out.push(...files(dir, r)); else out.push(r);
  }
  return out;
}

// The same bytes for the same files, on any system: fixed dates and order.
function zip(list) {
  const parts = [], dirs = [];
  let at = 0;
  for (const { name, data } of list) {
    const n = Buffer.from(name), z = zlib.deflateRawSync(data, { level: 9 });
    const store = z.length >= data.length, body = store ? data : z;
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(store ? 0 : 8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0x21, 8);
    h.writeUInt32LE(zlib.crc32(data), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), h, n, body);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((0o100644 << 16) >>> 0, 6); tail.writeUInt32LE(at, 10);
    dirs.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 3]), h, tail.subarray(0, 0), Buffer.concat([tail.subarray(0, 2), tail.subarray(2, 14)]), n);
    at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(dirs), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

function plugins() {
  const dir = path.join(ROOT, 'plugins');
  return fs.readdirSync(dir).sort().map((id) => {
    const at = path.join(dir, id);
    const r = M.manifest(JSON.parse(fs.readFileSync(path.join(at, 'twindesk-plugin.json'), 'utf8')));
    if (!r.ok) throw new Error(`${id}: ${r.why}`);
    const { m } = r;
    if (m.id !== id) throw new Error(`${id}: its manifest says ${m.id}`);
    for (const k of ['description', 'author', 'license']) if (!m[k]) throw new Error(`${id}: ${k} is missing`);
    const list = files(at);
    for (const f of list) {
      if (!f.split('/').every((x) => /^[\w@+-][\w@+. -]*$/.test(x) && !/[. ]$/.test(x))) throw new Error(`${id}/${f}: letters, digits, - _ . only`);
      if (/\.(exe|dll|so|dylib|node|bin|zip|tdplugin)$/i.test(f)) throw new Error(`${id}/${f}: no built files, they can’t be reviewed`);
    }
    for (const f of [m.main, m.page && m.page.html].filter(Boolean)) if (!list.includes(f)) throw new Error(`${id}: ${f} is missing`);
    const shipped = list.filter((f) => !/^test\//.test(f)).map((name) => ({ name, data: fs.readFileSync(path.join(at, ...name.split('/'))) }));
    // What's in it, whatever zlib packed it: how check knows a published version was changed.
    return { m, data: zip(shipped), src: sha(shipped.map((f) => `${sha(f.data)} ${f.name}\n`).join('')) };
  });
}

// What the Plugins window shows of a plugin beside its name (media/<id>/, README.md): its icon, its pictures in the
// README's order, each with its SHA-256, and what the README says.
function shown(id) {
  const dir = path.join(ROOT, 'media', id);
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f) : null);
  const readme = String(read(path.join(ROOT, 'plugins', id, 'README.md')) || '');
  const svg = read(path.join(dir, 'icon.svg'));
  if (svg && (svg.length > 16384 || /<script|<foreignObject|\son\w+=|href=/i.test(svg))) throw new Error(`media/${id}/icon.svg: a plain drawing, up to 16 KB`);
  const pictures = [];
  for (const m of readme.matchAll(/^!\[(.*?)\]\((?:[^)]*\/)?media\/([\w-]+)\/([\w-]+\.png)\)/gm)) {
    const data = m[2] === id && read(path.join(dir, m[3]));
    if (!data) throw new Error(`${id}: README.md shows ${m[2]}/${m[3]}, which isn’t in media/${id}`);
    if (data.length > 4 * 1024 * 1024) throw new Error(`media/${id}/${m[3]}: up to 4 MB`);
    if (pictures.length < 10) pictures.push({ file: `media/${id}/${m[3]}`, text: m[1].slice(0, 200), sha256: sha(data) });
  }
  return { icon: svg ? 'data:image/svg+xml;base64,' + svg.toString('base64') : '', pictures, about: M.about(readme) };
}
// The day a plugin's folder last changed (YYYY-MM-DD).
const dayOf = (id) => { try { return require('child_process').execFileSync('git', ['log', '-1', '--format=%cs', '--', `plugins/${id}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };

function check() {
  const index = readIndex();
  const all = plugins();
  for (const { m, data, src } of all) {
    shown(m.id);
    const p = index.plugins.find((x) => x.id === m.id);
    const v = p && p.versions.find((x) => x.version === m.version);
    if (v && v.src !== src) throw new Error(`${m.id} changed but is still ${m.version}: raise its version`);
    if (p && !v && p.versions.some((x) => M.compare(x.version, m.version) >= 0)) throw new Error(`${m.id} ${m.version} isn’t newer than what’s published`);
    console.log(`${m.id} ${m.version}: ok, ${data.length} bytes${v ? '' : ', new'}`);
  }
  return all.filter(({ m }) => !((index.plugins.find((x) => x.id === m.id) || { versions: [] }).versions.some((x) => x.version === m.version)));
}

const nameOf = (m) => `${m.id}-${m.version}`;

function pack() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  for (const { m, data } of check()) fs.writeFileSync(path.join(DIST, `${nameOf(m)}.tdplugin`), data);
}

function index() {
  const pem = process.env.STORE_KEY || fs.readFileSync(process.env.STORE_KEY_FILE, 'utf8');
  const v = readIndex();
  const fresh = check();
  const now = new Set(fs.readdirSync(path.join(ROOT, 'plugins')));
  const kept = v.plugins.filter((p) => now.has(p.id)); // a folder taken out leaves the store
  const was = JSON.stringify(v.plugins);
  for (const { m, data: made, src } of fresh) {
    const packed = path.join(DIST, `${nameOf(m)}.tdplugin`);
    const data = fs.existsSync(packed) ? fs.readFileSync(packed) : made; // the very file that was released
    let p = kept.find((x) => x.id === m.id);
    if (!p) kept.push(p = { id: m.id, versions: [] });
    Object.assign(p, { name: m.name, description: m.description, author: m.author, license: m.license, homepage: m.homepage });
    const notes = path.join(ROOT, 'plugins', m.id, 'CHANGES.md'); // what's new in this version, a line or two
    p.versions.unshift({
      version: m.version, src, twindesk: m.twindesk, needs: [...m.needs, ...m.wants], notes: fs.existsSync(notes) ? fs.readFileSync(notes, 'utf8').trim().slice(0, 2000) : '',
      files: (m.platforms.length === 3 ? ['any'] : m.platforms).map((os) => ({ os, arch: 'any', url: `${RELEASES}/${nameOf(m)}/${nameOf(m)}.tdplugin`, sha256: sha(data), size: data.length })),
    });
  }
  for (const p of kept) {
    Object.assign(p, shown(p.id));
    if (!p.versions[0].date) p.versions[0].date = dayOf(p.id);
  }
  kept.sort((a, b) => (a.id < b.id ? -1 : 1));
  if (JSON.stringify(kept) === was && fs.existsSync(INDEX + '.sig')) return console.log('index: nothing new');
  const text = JSON.stringify({ format: 1, serial: v.serial + 1, plugins: kept }, null, 2) + '\n';
  fs.writeFileSync(INDEX, text);
  fs.writeFileSync(INDEX + '.sig', crypto.sign(null, Buffer.from(text), crypto.createPrivateKey(pem)).toString('base64') + '\n');
  console.log(`index: serial ${v.serial + 1}, ${kept.length} plugins`);
}

function keygen(file) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
  console.log(Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64'));
}

const [, , cmd, arg] = process.argv;
try {
  if (cmd === 'check') check(); else if (cmd === 'pack') pack(); else if (cmd === 'index') index(); else if (cmd === 'keygen' && arg) keygen(arg);
  else throw new Error('check | pack | index | keygen <file>');
} catch (e) { console.error(e.message); process.exit(1); }
