// TwinDesk plugins. GPL-3.0, see LICENSE.
// The only file that knows OpenSkydive. Swap it to use another engine.
'use strict';

const http = require('http');
const { execFile } = require('child_process');

const TEAM = 'MS8684M3D6'; // the Developer ID that signs OpenSkydive.app
const APP_ID = 'fun.brezza.openskydive.app';
const signedAs = (id) => `identifier "${id}" and anchor apple generic and certificate leaf[subject.OU] = "${TEAM}"`;
const STATES = ['running', 'done', 'error', 'stopped', 'timeout'];
const MAX_REPLY = 2 * 1024 * 1024;

class EngineError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

// Resolves with stdout; rejects when the program fails.
const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 10000, maxBuffer: 1024 * 1024 }, (e, out) => (e ? reject(e) : resolve(String(out))));
});

function createEngine({ port, key, exec = run, timeout = 10000 }) {
  let trusted = ''; // "pid:ppid" already checked

  // Is what listens on the port the service that the signed OpenSkydive app started? Anything unclear: no.
  async function verify() {
    try {
      const p = port();
      const out = await exec('/usr/sbin/lsof', ['-nP', '-t', `-iTCP:${p}`, '-sTCP:LISTEN']);
      const pids = [...new Set(out.split('\n').map((x) => x.trim()).filter(Boolean))];
      if (pids.length !== 1 || !/^\d+$/.test(pids[0])) return false;
      const pid = pids[0];
      const parent = (await exec('/bin/ps', ['-o', 'ppid=', '-p', pid])).trim();
      if (!/^\d+$/.test(parent) || Number(parent) <= 1) return false;
      if (trusted === `${pid}:${parent}`) return true;
      await exec('/usr/bin/codesign', ['--verify', `-R=${signedAs('node')}`, pid]);
      await exec('/usr/bin/codesign', ['--verify', `-R=${signedAs(APP_ID)}`, parent]);
      trusted = `${pid}:${parent}`;
      return true;
    } catch { return false; }
  }

  function request(method, path, { body, secret } = {}) {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
      const headers = { 'x-openskydive-client': 'openskydive-control' };
      if (secret) headers.authorization = `Bearer ${secret}`;
      if (data) { headers['content-type'] = 'application/json'; headers['content-length'] = data.length; }
      // Loopback only, whatever the port setting says.
      const req = http.request({ host: '127.0.0.1', port: port(), method, path, headers, agent: false }, (res) => {
        const parts = [];
        let size = 0;
        res.on('data', (c) => { size += c.length; if (size > MAX_REPLY) req.destroy(); else parts.push(c); });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* not JSON */ }
          resolve({ status: res.statusCode, json });
        });
        res.on('error', () => reject(new EngineError('no_engine')));
      });
      req.setTimeout(timeout, () => req.destroy());
      req.on('error', () => reject(new EngineError('no_engine')));
      req.on('close', () => reject(new EngineError('no_engine'))); // ignored once resolved
      req.end(data);
    });
  }

  // A request that carries the key: only after the listener is checked. body() is read after the check.
  async function send(method, path, body) {
    const secret = key();
    if (!secret) throw new EngineError('no_key');
    if (!(await verify())) throw new EngineError('not_real');
    const r = await request(method, path, { body: typeof body === 'function' ? body() : body, secret });
    if (r.status === 401 || r.status === 403) throw new EngineError('bad_key');
    return r;
  }

  const ok = (r) => {
    if (r.status !== 200 || !r.json || typeof r.json !== 'object') throw new EngineError('bad_reply', `status ${r.status}`);
    return r.json;
  };

  return {
    verify,

    // The key OpenSkydive was started with (`launchctl setenv`). Read here, so it never touches the clipboard,
    // which TwinDesk can share with the phone.
    async launchKey() {
      try { return (await exec('/bin/launchctl', ['getenv', 'OPENSKYDIVE_TOKEN'])).trim(); } catch { return ''; }
    },

    // Public route, no key. Says which AI model the screen goes to.
    async health() {
      if (!(await verify())) throw new EngineError('not_real'); // a fake listener could name any model
      const j = ok(await request('GET', '/health'));
      if (j.name !== 'openskydive') throw new EngineError('bad_reply');
      // Tasks use the built-in planner (agent.provider). The top-level model only reads the screen, and models.agent
      // names an attached MCP agent (such as Claude) that tasks never use.
      const name = String((j.agent && j.agent.provider) || '');
      const list = (j.decider && Array.isArray(j.decider.providers) && j.decider.providers) || [];
      const p = list.find((x) => x && x.name === name) || {};
      return { model: String(p.model || ''), provider: name };
    },

    async start({ instruction, apps }) {
      const r = await send('POST', '/agent/task', { instruction, apps, approve: 'acts', approval_seconds: 120, max_turns: 20, max_seconds: 300 });
      if (r.status === 409) throw new EngineError('busy');
      if (r.status === 503) throw new EngineError('no_model');
      const j = ok(r);
      if (typeof j.run_id !== 'string' || !j.run_id) throw new EngineError('bad_reply');
      return { runId: j.run_id };
    },

    async status(runId) {
      const r = await send('GET', `/agent/task?run_id=${encodeURIComponent(runId)}`);
      if (r.status === 404) throw new EngineError('gone');
      const j = ok(r);
      if (j.run_id !== runId || !STATES.includes(j.state) || !Array.isArray(j.pending) || !Array.isArray(j.steps) || !Array.isArray(j.apps)) throw new EngineError('bad_reply');
      return { state: j.state, text: typeof j.text === 'string' ? j.text : '', apps: j.apps, pending: j.pending, steps: j.steps };
    },

    // allow: true, or a function asked at the very last moment.
    async approve(runId, approvalId, allow) {
      const r = await send('POST', '/agent/task/approve', () => ({ run_id: runId, approval_id: approvalId, allow: (typeof allow === 'function' ? allow() : allow) === true }));
      if (r.status === 404) return false; // no longer waiting
      ok(r);
      return true;
    },

    async stop(runId) {
      ok(await send('POST', '/agent/stop', { run_id: runId }));
    },
  };
}

module.exports = { createEngine, EngineError };
