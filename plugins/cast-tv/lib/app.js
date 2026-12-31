// TwinDesk plugins. GPL-3.0, see LICENSE.
// Cast to TV controller and TwinDesk sidebar page.
// Zero network activity while idle: discovers only when asked, serves only the active picked file
// behind a random token, and polls playback only while actively casting and visible.
'use strict';

const { execFile } = require('child_process');
const path = require('path');
const { discover, isPrivateOrLocalIpv4 } = require('./ssdp.js');
const { discoverCast, CastClient, CAST_PORT } = require('./cast.js');
const { DlnaClient, formatTime, validateMediaUrl } = require('./dlna.js');
const { MediaServer, mimeFor } = require('./media-server.js');

const MAC_LOCAL_NET_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork';

const POLL_MS = 5000;
const LOOK_MS = 15000;
const ACTIVE_STATES = new Set(['PLAYING', 'PAUSED_PLAYBACK', 'TRANSITIONING']);

function guessTitle(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const base = path.basename(decodeURIComponent(u.pathname || ''));
    return base ? base.replace(/\.[^.]+$/, '') : u.hostname;
  } catch (_) {
    return 'Media stream';
  }
}

function start(ctx, deps = {}) {
  const runDiscover = deps.discover || discover;
  const runDiscoverCast = deps.discoverCast || discoverCast;
  const createClient = deps.createClient || ((device) => (device.kind === 'cast' ? new CastClient(device) : new DlnaClient(device)));
  const mediaServer = deps.mediaServer || new MediaServer();
  const openLocalNetwork = deps.openLocalNetwork || (() => new Promise((resolve, reject) => {
    execFile('/usr/bin/open', [MAC_LOCAL_NET_URL], (err) => (err ? reject(new Error('Couldn’t open System Settings.')) : resolve()));
  }));
  const isMac = Boolean(ctx.system && ctx.system.os === 'mac');

  const devices = new Map(); // id -> device
  let selectedId = '';
  let pickedFile = '';
  let mediaUrl = '';
  let manualHost = '';
  let scanning = false;
  let multicastBlocked = false;
  let scanAbort = null;
  let note = '';
  let noteKind = '';
  let active = null; // { device, client, token, title, uri, state, position, duration, volume, muted }
  let pollStop = null;
  let polling = false;
  let lookStop = null;
  let lookedAt = 0;
  let stopped = false;

  const log = typeof ctx.log === 'function' ? (...a) => ctx.log(...a) : () => {};
  const refresh = () => { if (!stopped) ctx.ui.refresh(); };
  const setNote = (text, kind = '') => { note = text; noteKind = kind; refresh(); };

  const stopPolling = () => {
    if (pollStop) { pollStop(); pollStop = null; }
  };

  const stopLookWatch = () => {
    if (lookStop) { lookStop(); lookStop = null; }
  };

  const startPolling = () => {
    if (pollStop || !active || stopped) return;
    pollStop = ctx.every(POLL_MS, async () => {
      if (!active || stopped) return stopPolling();
      if (lookedAt && Date.now() - lookedAt > LOOK_MS) return stopPolling();
      if (polling) return;
      const cur = active;
      polling = true;
      try {
        const [tr, pos] = await Promise.all([
          cur.client.transportInfo(),
          cur.client.positionInfo(),
        ]);
        if (active !== cur || stopped) return;
        cur.state = tr.state || cur.state;
        if (pos.duration > 0) cur.duration = pos.duration;
        cur.position = pos.position;
        if (!ACTIVE_STATES.has(cur.state)) stopPolling();
        refresh();
      } catch (e) {
        if (active === cur && !stopped) {
          note = e.message || 'Lost connection to the TV.';
          noteKind = 'warn';
          refresh();
        }
      } finally {
        polling = false;
      }
    });
  };

  const releaseActiveToken = async () => {
    if (!active) return;
    const tok = active.token;
    active.token = '';
    if (tok) mediaServer.revoke(tok);
    if (!mediaServer.entries || mediaServer.entries.size === 0) {
      await mediaServer.stop().catch(() => {});
    }
  };

  async function findTvs() {
    if (scanning) return;
    scanning = true;
    setNote('Looking for DLNA and Google Cast TVs on your network…');
    scanAbort = new AbortController();
    const waitSec = Math.max(1, Math.min(8, Number(ctx.settings().timeout) || 3));
    const errs = [];
    const onErr = (msg) => { errs.push(msg); log(msg); };
    const onDevice = (d) => {
      devices.set(d.id, d);
      if (!selectedId) selectedId = d.id;
      refresh();
    };
    try {
      const [dlnaFound, castFound] = await Promise.all([
        runDiscover({ timeoutMs: waitSec * 1000, signal: scanAbort.signal, onDevice, log: onErr }),
        runDiscoverCast({ timeoutMs: waitSec * 1000, signal: scanAbort.signal, onDevice, log: onErr }),
      ]);
      for (const d of [...dlnaFound, ...castFound]) devices.set(d.id, d);
      log(`scan done: dlna=${dlnaFound.length} cast=${castFound.length}${errs.length ? ` errs=${errs.length}` : ''}`);
      if (!selectedId && devices.size) selectedId = devices.keys().next().value;
      if (devices.size) {
        multicastBlocked = false;
        setNote(`Found ${devices.size} ${devices.size === 1 ? 'TV' : 'TVs'}.`, 'good');
      } else if (errs.some((m) => /EHOSTUNREACH|EPERM|EACCES/.test(m))) {
        multicastBlocked = true;
        setNote('Local network multicast was blocked for TwinDesk. Allow TwinDesk in System Settings › Local Network, or add the TV by IP below.', 'warn');
      } else {
        multicastBlocked = false;
        setNote('No DLNA or Google Cast TVs answered. Make sure the TV is on the same Wi-Fi network, or add a Google Cast TV by IP below.', 'warn');
      }
    } catch (e) {
      setNote(e.message || 'Discovery failed.', 'bad');
    } finally {
      scanAbort = null;
      scanning = false;
      refresh();
    }
  }

  function targetDevice(id) {
    const dev = devices.get(id || selectedId);
    if (!dev) throw new Error('Find and select a TV first.');
    selectedId = dev.id;
    return dev;
  }

  async function beginCast(dev, source) {
    let token = '';
    let uri = '';
    let title = '';
    let mime = 'video/mp4';

    if (source.file) {
      const shared = await mediaServer.share(source.file, dev.host);
      token = shared.token;
      uri = shared.url;
      title = shared.title;
      mime = shared.mime;
    } else {
      uri = validateMediaUrl(source.url);
      title = guessTitle(uri);
      mime = mimeFor(new URL(uri).pathname);
      if (mime === 'application/octet-stream') mime = 'video/mp4';
    }

    const client = createClient(dev);
    const prev = active;
    const oldToken = prev ? prev.token : '';
    try {
      await client.load({ uri, title, mime });
    } catch (e) {
      if (typeof client.close === 'function') client.close();
      if (token) mediaServer.revoke(token);
      if (!mediaServer.entries || mediaServer.entries.size === 0) await mediaServer.stop().catch(() => {});
      throw e;
    }

    if (prev && prev.client && typeof prev.client.close === 'function') prev.client.close();
    if (oldToken) mediaServer.revoke(oldToken);
    let volume = 50;
    let muted = false;
    if (dev.renderingControl) {
      const [v, m] = await Promise.allSettled([client.volume(), client.mute()]);
      if (v.status === 'fulfilled') volume = v.value;
      if (m.status === 'fulfilled') muted = m.value;
    }
    active = {
      device: dev,
      client,
      token,
      title,
      uri,
      state: 'PLAYING',
      position: 0,
      duration: 0,
      volume,
      muted,
    };
    setNote(`Casting “${title}” to ${dev.name}.`, 'good');
    if (ctx.notify) ctx.notify('Cast to TV', `Playing “${title}” on ${dev.name}`);
    startPolling();
  }

  async function stopCast() {
    if (!active) return;
    const cur = active;
    stopPolling();
    active = null;
    try { await cur.client.stop(); } catch (_) { /* TV may already be off */ }
    if (typeof cur.client.close === 'function') cur.client.close();
    if (cur.token) mediaServer.revoke(cur.token);
    await mediaServer.stop().catch(() => {});
    setNote('Stopped.');
  }

  const requireActive = () => {
    if (!active) throw new Error('Nothing is casting right now.');
    return active;
  };

  ctx.handle('scan', findTvs);
  ctx.handle('openLocalNet', async () => {
    if (!isMac) throw new Error('Open System Settings › Privacy & Security › Local Network.');
    await openLocalNetwork();
    setNote('Toggle TwinDesk on under Local Network (off → on if already on), then restart TwinDesk.');
  });
  ctx.handle('setManualHost', (args) => {
    manualHost = String((args && args.value) || '').trim();
    refresh();
  });
  ctx.handle('addCast', async (args) => {
    const raw = String((args && args.host) || manualHost || '').trim();
    const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(raw);
    if (!m || !isPrivateOrLocalIpv4(m[1])) throw new Error('Enter a local TV IPv4 address (for example 192.168.1.50).');
    const host = m[1];
    const port = m[2] ? Number(m[2]) : CAST_PORT;
    if (port < 1 || port > 65535) throw new Error('Enter a valid port between 1 and 65535.');
    const dev = {
      id: `cast:${host}:${port}`,
      kind: 'cast',
      name: `Google Cast (${host})`,
      manufacturer: 'Google Cast',
      model: '',
      host,
      port,
      renderingControl: true,
    };
    const probe = createClient(dev);
    try {
      await probe.volume();
    } finally {
      if (typeof probe.close === 'function') probe.close();
    }
    manualHost = raw;
    devices.set(dev.id, dev);
    selectedId = dev.id;
    setNote(`Connected to ${dev.name}.`, 'good');
  });
  ctx.handle('select', (args) => {
    const dev = targetDevice(args && args.id);
    setNote(`Selected ${dev.name}.`);
  });
  ctx.handle('pickFile', async () => {
    const list = await ctx.pickFiles();
    if (!list || !list.length) return;
    pickedFile = list[0];
    mediaUrl = '';
    const dev = devices.get(selectedId);
    if (dev) await beginCast(dev, { file: pickedFile });
    else setNote(`Ready: ${path.basename(pickedFile)}. Find and select a TV to cast.`);
  });
  ctx.handle('castFile', async (args) => {
    if (!pickedFile) throw new Error('Choose a video or audio file first.');
    await beginCast(targetDevice(args && args.id), { file: pickedFile });
  });
  ctx.handle('setUrl', (args) => {
    mediaUrl = String((args && args.value) || '').trim();
    if (mediaUrl) pickedFile = '';
    refresh();
  });
  ctx.handle('castUrl', async (args) => {
    const url = String((args && args.url) || mediaUrl || '').trim();
    if (!url) throw new Error('Enter an http:// or https:// media URL first.');
    mediaUrl = url;
    pickedFile = '';
    await beginCast(targetDevice(args && args.id), { url });
  });
  ctx.handle('toggle', async () => {
    const cur = requireActive();
    if (cur.state === 'PAUSED_PLAYBACK') {
      await cur.client.play();
      cur.state = 'PLAYING';
      startPolling();
    } else {
      await cur.client.pause();
      cur.state = 'PAUSED_PLAYBACK';
    }
    refresh();
  });
  ctx.handle('stop', stopCast);
  ctx.handle('seek', async (args) => {
    const cur = requireActive();
    const pos = Math.max(0, Math.min(cur.duration || Number.MAX_SAFE_INTEGER, Number(args && args.value) || 0));
    await cur.client.seek(pos);
    cur.position = pos;
    refresh();
  });
  ctx.handle('jump', async (args) => {
    const cur = requireActive();
    const delta = Number(args && args.by) || 0;
    const pos = Math.max(0, cur.duration ? Math.min(cur.duration, cur.position + delta) : cur.position + delta);
    await cur.client.seek(pos);
    cur.position = pos;
    refresh();
  });
  ctx.handle('volume', async (args) => {
    const cur = requireActive();
    const level = Math.max(0, Math.min(100, Math.round(Number(args && args.value) || 0)));
    await cur.client.setVolume(level);
    cur.volume = level;
    refresh();
  });
  ctx.handle('mute', async (args) => {
    const cur = requireActive();
    const on = Boolean(args && args.value);
    await cur.client.setMute(on);
    cur.muted = on;
    refresh();
  });

  ctx.onStop(async () => {
    stopped = true;
    stopPolling();
    stopLookWatch();
    if (scanAbort) scanAbort.abort();
    await releaseActiveToken();
    if (active && active.client && typeof active.client.close === 'function') active.client.close();
    active = null;
    await mediaServer.stop().catch(() => {});
  });

  const draw = () => {
    lookedAt = Date.now();
    if (active && ACTIVE_STATES.has(active.state) && !pollStop) startPolling();
    if (!lookStop && active) {
      lookStop = ctx.every(LOOK_MS, () => {
        if (!active || Date.now() - lookedAt > LOOK_MS) {
          stopPolling();
          stopLookWatch();
        }
      });
    }

    const cards = [];
    const devList = [...devices.values()];

    // Now playing card when actively casting.
    if (active) {
      const playing = active.state === 'PLAYING';
      const timeText = active.duration > 0
        ? `${formatTime(active.position)} / ${formatTime(active.duration)}`
        : formatTime(active.position);
      const rows = [
        {
          label: active.title,
          hint: `${active.device.name} · ${active.state.replace(/_/g, ' ').toLowerCase()}`,
          value: timeText,
          kind: playing ? 'good' : '',
        },
        {
          label: 'Playback',
          buttons: [
            { label: '−15 s', op: 'jump', args: { by: -15 } },
            { label: playing ? 'Pause' : 'Play', op: 'toggle', primary: true },
            { label: '+30 s', op: 'jump', args: { by: 30 } },
            { label: 'Stop', op: 'stop', danger: true },
          ],
        },
      ];
      if (active.duration > 0) {
        rows.push({
          label: 'Position',
          hint: timeText,
          slider: { op: 'seek', value: Math.min(active.position, active.duration), min: 0, max: active.duration, step: 1 },
        });
      }
      if (active.device.renderingControl) {
        rows.push(
          { label: 'Volume', value: `${active.volume}%`, slider: { op: 'volume', value: active.volume, min: 0, max: 100, step: 1 } },
          { label: 'Mute', switch: { op: 'mute', value: active.muted } },
        );
      }
      cards.push({ title: 'Now playing', rows });
    }

    // Cast source card.
    const castRows = [
      {
        label: pickedFile ? path.basename(pickedFile) : 'Local file',
        hint: pickedFile ? 'Served only to your TV while casting' : 'MP4, MKV, WebM, MOV, MP3, FLAC and more (native TV decoding)',
        buttons: pickedFile
          ? [
              { label: 'Choose another…', op: 'pickFile' },
              { label: 'Cast file', op: 'castFile', primary: true },
            ]
          : [{ label: 'Choose file & cast…', op: 'pickFile', primary: true }],
      },
      {
        label: 'Media URL',
        hint: 'Direct http:// or https:// stream link',
        input: { op: 'setUrl', value: mediaUrl, placeholder: 'https://example.com/video.mp4', max: 1000 },
        button: { label: 'Cast URL', op: 'castUrl' },
      },
    ];
    cards.push({
      title: 'Media',
      note: note ? { kind: noteKind, text: note } : null,
      rows: castRows,
    });

    // Discovered DLNA TVs card.
    const deviceRows = devList.map((d) => {
      const isSelected = d.id === selectedId;
      const meta = [d.manufacturer, d.model, d.host].filter(Boolean).join(' · ');
      const buttons = [];
      if (!isSelected) buttons.push({ label: 'Select', op: 'select', args: { id: d.id } });
      if (pickedFile) buttons.push({ label: 'Cast file', op: 'castFile', args: { id: d.id }, primary: isSelected });
      else if (mediaUrl) buttons.push({ label: 'Cast URL', op: 'castUrl', args: { id: d.id }, primary: isSelected });
      return {
        label: d.name,
        hint: meta,
        value: isSelected ? `Selected · ${d.kind === 'cast' ? 'Google Cast' : 'DLNA'}` : (d.kind === 'cast' ? 'Google Cast' : 'DLNA'),
        kind: isSelected ? 'good' : '',
        buttons,
      };
    });
    cards.push({
      title: 'TVs on your network',
      note: devList.length ? null : { kind: '', text: 'Press Find TVs to search for DLNA and Google Cast TVs and speakers.' },
      rows: [
        ...(multicastBlocked && isMac ? [{
          label: 'Local Network permission needed',
          hint: 'Allow TwinDesk (or toggle it off and on), then restart TwinDesk and press Find TVs.',
          button: { label: 'Open Settings', op: 'openLocalNet', primary: true },
        }] : []),
        {
          label: scanning ? 'Searching…' : 'TV discovery',
          hint: 'One-shot SSDP (DLNA) and mDNS (Google Cast) search',
          button: { label: scanning ? 'Searching…' : 'Find TVs', op: 'scan', primary: !devList.length },
        },
        {
          label: 'Google Cast IP',
          hint: 'Fallback if multicast discovery is blocked (default port 8009)',
          input: { op: 'setManualHost', value: manualHost, placeholder: '192.168.1.50', max: 40 },
          button: { label: 'Add TV', op: 'addCast' },
        },
        ...deviceRows,
        { setting: 'timeout' },
      ],
    });

    return cards;
  };

  ctx.ui.page('main', draw);
  ctx.page(draw);

  return {
    dispose() {
      stopped = true;
      stopPolling();
      stopLookWatch();
      if (scanAbort) scanAbort.abort();
      if (active && active.client && typeof active.client.close === 'function') active.client.close();
      mediaServer.stop().catch(() => {});
    },
    _debug: () => ({ devices: [...devices.values()], selectedId, active }),
  };
}

module.exports = { start, guessTitle, MAC_LOCAL_NET_URL };
