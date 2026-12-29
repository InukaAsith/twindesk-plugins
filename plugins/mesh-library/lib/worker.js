// Media Library. GPL-3.0, see LICENSE.
// The library's own thread: questions in, answers out, and its own questions to the other computers through main.js.
'use strict';

const { parentPort, workerData } = require('worker_threads');
const { Library } = require('./library.js');

const asks = new Map();
let seq = 0;
const lib = new Library({
  dir: workerData.dir, me: workerData.me, ...workerData.test,
  ask: (dev, op, data) => new Promise((ok, no) => { const q = ++seq; asks.set(q, [ok, no]); parentPort.postMessage({ ask: q, dev, op, data }); }),
  say: (event, data) => parentPort.postMessage({ event, data }),
});
const CALLS = new Set(['look', 'addFolder', 'changeFolder', 'removeFolder', 'skip', 'scanAll', 'answer', 'peers', 'sync', 'heard', 'forget', 'setKept', 'list', 'ids', 'rows', 'groups', 'letters', 'home', 'fav', 'tree', 'info', 'summary',
  'listNew', 'listName', 'listDelete', 'listAdd', 'listRemove', 'listMove', 'edit', 'undoFound', 'file', 'where', 'cover', 'start', 'sounds', 'watched', 'seen']);
const NET = new Set(['start', 'halt', 'allow', 'reviews', 'pick', 'art', 'state']);

parentPort.on('message', async (m) => {
  if (m.answer) { const a = asks.get(m.answer); asks.delete(m.answer); if (a) a[m.error ? 1 : 0](m.error ? new Error(m.error) : m.value); return; }
  if (m.stop) { lib.stop(); parentPort.postMessage({ stopped: true }); parentPort.close(); return; }
  try {
    const net = m.call.startsWith('net.'), name = net ? m.call.slice(4) : m.call;
    if (!(net ? NET : CALLS).has(name)) throw new Error(`no ${m.call}`);
    let value = net ? lib.net[name](...m.args) : lib[name](...m.args);
    if (value && typeof value.then === 'function' && name !== 'sync' && name !== 'heard') value = await value; else if (name === 'sync' || name === 'heard') value = undefined;
    parentPort.postMessage({ q: m.q, value });
  } catch (e) { parentPort.postMessage({ q: m.q, error: String((e && e.message) || e) }); }
});
