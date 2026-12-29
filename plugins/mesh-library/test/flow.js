// Media Library. GPL-3.0, see LICENSE.
// The line stays free: on a made-up slow one, how long a pointer's message waits while the library takes all it wants.
'use strict';

const assert = require('assert');
const { Flow, pace, LEAST, MOST } = require('../lib/flow.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A line of `rate` bytes a second that carries one thing after the other, as a Wi-Fi does; the pointer's go through it too.
function line(rate, delay = 4) {
  const l = { rate, free: 0, sent: 0, most: 0 };
  l.carry = async (bytes) => { const now = performance.now(), from = Math.max(now, l.free); l.free = from + (bytes / l.rate) * 1000; l.sent += bytes; await wait(l.free - now + delay); };
  return l;
}
const make = (l, answer) => { const stops = [], f = new Flow({ onStop: (fn) => stops.push(fn), peer: { ask: async (dev, op, d) => { const r = await answer(op, d); await l.carry(200 + (r.b ? r.b.length : 0)); return r; } } }); return { f, stop: () => stops.forEach((s) => s()) }; };
const full = (op, d) => (op === 'hello' ? {} : { b: Buffer.alloc(d.most).toString('base64') });
async function pointer(l, ms) { const all = [], end = performance.now() + ms; while (performance.now() < end) { const t = performance.now(); await l.carry(60); all.push(performance.now() - t); await wait(8); } all.sort((a, b) => a - b); return { mid: all[all.length >> 1], p95: all[Math.floor(all.length * 0.95)], max: all.at(-1) }; }

(async () => {
  const out = [];
  const run = async (name, rate, most, delay) => {
    const l = line(rate, delay), { f, stop } = make(l, full); let on = true, got = 0;
    const greedy = async (prio) => { while (on) { const r = await f.get('a', 'read', {}, { prio }).catch(() => null); if (r) got += r.b.length * 0.75; } };
    greedy(0); greedy(1); greedy(2); greedy(3); await wait(900);
    const before = got, p = await pointer(l, 2200), kbs = Math.round((got - before) / 2.2 / 1000); on = false; stop();
    out.push(`${name}: pointer ${p.mid.toFixed(0)} ms, 95% ${p.p95.toFixed(0)}, worst ${p.max.toFixed(0)}; library ${kbs} KB/s of ${Math.round(rate / 1000)}`);
    assert.ok(p.p95 < most, out.at(-1)); assert.ok(kbs > (rate / 1000) * (delay ? 0.03 : 0.12), `still gets something: ${out.at(-1)}`);
    return f;
  };
  await Promise.all([run('good Wi-Fi', 12e6, 40), run('poor Wi-Fi', 800e3, 130), run('very poor', 300e3, 150), run('far, 100 ms', 6e6, 170, 100)]);
  // A line that turns bad: smaller pieces at once, bigger again when it's good.
  const l = line(10e6), { f, stop } = make(l, full); for (let i = 0; i < 12; i++) await f.get('a', 'read', {}, { prio: 0 }); assert.strictEqual(f.size('a'), MOST);
  l.rate = 250e3; for (let i = 0; i < 5; i++) await f.get('a', 'read', {}, { prio: 0 }); assert.ok(f.size('a') < MOST / 5, `${f.size('a')}`); assert.ok(f.size('a') >= LEAST);
  l.rate = 10e6; for (let i = 0; i < 12; i++) await f.get('a', 'read', {}, { prio: 0 }); assert.ok(f.size('a') > MOST / 2);
  // What plays first, one piece at a time; waiting there isn't the line's fault.
  const order = []; let now = 0, most = 0; const g = make(l, async (op) => { if (op === 'hello') return {}; now++; most = Math.max(most, now); await wait(5); order.push(op); now--; return op === 'slow' ? (await wait(300), { b: 'AAAA', w: 300 }) : { b: 'AAAA' }; }).f;
  const all = ['a3', 'b2', 'c0', 'd1', 'e0'].map((x) => g.get('z', x, {}, { prio: Number(x[1]) })); await Promise.all(all); assert.deepStrictEqual(order, ['c0', 'e0', 'd1', 'b2', 'a3']); assert.strictEqual(most, 1);
  const s = g.size('z'); await g.get('z', 'slow', {}, { prio: 0 }); assert.strictEqual(g.size('z'), s);
  const bad = make(l, async () => { throw new Error('gone'); }).f; await assert.rejects(bad.get('q', 'x', {}), /gone/); stop(); await assert.rejects(f.get('a', 'x', {}), /off/);
  const t = performance.now(), p = pace(100000, 50000); await p(50000); assert.ok(performance.now() - t < 30, 'the beginning at once'); await p(30000); const took = performance.now() - t; assert.ok(took > 250 && took < 420, `${took}`);
  console.log(out.join('\n')); console.log('mesh-library flow: ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
