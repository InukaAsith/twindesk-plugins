// Media Library. GPL-3.0, see LICENSE.
// Managing the library: its folders and computers, what to put right, details from the internet, downloads; and the
// questions about a song's details.
'use strict';
(() => {
  const { $, el, run, lib, long, size, time, many, toast, dialog, no, yes, sure, btn } = ML;
  const nameOf = (id) => ML.nameOf(id);
  let panelKey = '';
  function panel(force) {
    const S = ML.S, s = S && S.summary; if (ML.V.kind !== 'manage' || !s) return;
    const key = JSON.stringify([s.folders, s.scan, s.devices, s.fix, s.online, S.prefs, S.down.bytes, S.down.waiting, S.down.note]);
    if ((key === panelKey && !force) || ($('panel').contains(document.activeElement) && document.activeElement.matches('input'))) return; panelKey = key;
    const card = (title, text, ...kids) => el('section', { cls: 'card' }, el('h3', { text: title }), text ? el('p', { cls: 'muted small', text }) : null, ...kids);
    const row = (name, sub, ...btns) => el('div', { cls: 'line' }, el('div', { cls: 'w' }, el('div', { text: name }), sub ? el('div', { cls: 'small muted', text: sub }) : null), ...btns);
    const bar = (x) => { const i = el('i'), p = el('div', { cls: `prog${x === null ? ' any' : ''}` }, i); if (x !== null) i.style.width = `${Math.round(x * 100)}%`; return p; };
    const see = (fix, title) => btn('Show', () => ML.go({ ...ML.home('songs'), tab: 'manage', by: { fix }, title }, true));
    const o = s.online, n = o.run;
    const stat = (n, t, to) => el('button', { cls: 'stat', type: 'button', onclick: () => ML.go(ML.home(to)) }, el('b', { text: n.toLocaleString() }), el('span', { cls: 'small muted', text: t }));
    const kids = [
      el('div', { cls: 'stats' }, stat(s.songs, s.songs === 1 ? 'song' : 'songs', 'songs'), stat(s.albums, s.albums === 1 ? 'album' : 'albums', 'album'), stat(s.artists, s.artists === 1 ? 'artist' : 'artists', 'artist'), stat(s.films, s.films === 1 ? 'video' : 'videos', 'films'), el('div', { cls: 'stat' }, el('b', { text: s.length ? long(s.length) : '0' }), el('span', { cls: 'small muted', text: 'of music' }))),
      card('Music and video folders on this computer', s.folders.length ? 'All of these are in the library, on every computer. Add as many as you like, from any disk. The files stay where they are and are never changed.' : 'Choose where this computer keeps its music and videos. Add as many folders as you like, from any disk. The files stay where they are and are never changed.',
        ...s.folders.map((f) => { const name = f.path.split(/[\\/]/).filter(Boolean).pop() || f.path; return el('div', { cls: 'line folder' }, el('div', { cls: 'w' }, el('div', { cls: 'name', text: name }), el('div', { cls: 'small muted', text: f.path }),
          el('div', { cls: 'small muted', text: [f.off ? 'Not there now: is its disk connected?' : '', f.n || !f.v ? many(f.n, 'song') : '', f.v ? many(f.v, 'video') : '', f.watched && !f.off ? 'new files are added by themselves' : '', f.skip.length ? `left out: ${f.skip.join(', ')}` : ''].filter(Boolean).join(' · ') })),
        btn('Change…', () => addFolder(f)), btn('Subfolders…', () => skip(f)), btn('Remove', () => sure(`Remove “${name}” from the library?`, `${f.path}. Its files stay on the disk.`, 'Remove', () => lib('removeFolder', f.id)), 'danger')); }),
        s.scan ? el('div', {}, bar(s.scan.total ? s.scan.done / s.scan.total : null), el('div', { cls: 'small muted', text: s.scan.total ? `Reading ${s.scan.done.toLocaleString()} of ${s.scan.total.toLocaleString()} · ${s.scan.now}` : `Looking for files${s.scan.found ? `: ${s.scan.found.toLocaleString()} so far` : ''}` })) : null,
        el('div', { cls: 'line' }, btn(s.folders.length ? 'Add another folder…' : 'Add a folder…', () => addFolder(), 'primary'), s.folders.length && !s.scan ? btn('Look for new files', () => lib('scanAll')) : null)),
      s.devices.length ? card('Other computers', 'Each computer chooses its own folders: open Media Library there to add one.', ...s.devices.map((d) => row(d.name || 'Another computer', `${many(d.n, 'song')}${d.syncing ? ' · getting its list' : d.on ? '' : ' · not connected'}`, d.on ? null : btn('Forget', () => sure(`Forget ${d.name}?`, 'Its songs leave this list until it connects again.', 'Forget', () => lib('forget', d.id)))))) : null,
      card('To put right', '',
        s.fix.guess ? row(`${many(s.fix.guess, 'song')} without all their details`, 'Title, artist or album were guessed from the names of the files and folders', see('guess', 'Guessed details')) : null,
        s.fix.cover ? row(`${many(s.fix.cover, 'song')} without a cover`, '', see('cover', 'Without a cover')) : null,
        s.fix.dups ? row(`${many(s.fix.dups, 'song')} more than once on a computer`, 'The very same sound, whatever the file’s name', see('dups', 'More than once')) : null,
        s.fix.bad ? row(`${many(s.fix.bad, 'damaged file')}`, 'They can’t be read as music', see('bad', 'Damaged')) : null,
        !(s.fix.guess + s.fix.cover + s.fix.dups + s.fix.bad) ? el('p', { cls: 'muted', text: s.songs ? 'Nothing to put right.' : 'No songs yet.' }) : null),
      card('Details from the internet', n ? '' : 'From MusicBrainz, a free music database: album, year, genre and cover. What you wrote yourself is never replaced.',
        n ? el('div', {}, bar(n.total ? n.done / n.total : null), el('div', { cls: 'small muted', text: `${n.done.toLocaleString()} of ${n.total.toLocaleString()} · ${n.found.toLocaleString()} found · about ${long((n.total - n.done) * 1.3)} left · ${n.now}` })) : null,
        o.review ? row(`${many(o.review, 'song')} to check`, 'Something alike was found. Say which one it is.', btn('Check', review, 'primary')) : null,
        el('div', { cls: 'line' }, n ? btn('Stop', () => lib('net.halt')) : btn('Find what is missing', () => online('all'), 'primary'), n ? null : btn('Only the guessed ones', () => online('guess')), el('span', { cls: 'w' }), btn('Undo all', () => sure('Undo what was found online?', 'Songs go back to what their files say. What you wrote yourself stays.', 'Undo', async () => { const k = await lib('undoFound'); toast(`${many(k, 'song')} put back.`); })))),
      card('Downloads on this computer', S.down.note || `${many(S.down.n, 'song')}, ${size(S.down.bytes)}`,
        el('div', { cls: 'line' }, el('div', { cls: 'w' }, el('div', { text: 'Use at most' })), num('limit', 1, 2000), 'GB'), el('div', { cls: 'line' }, el('div', { cls: 'w' }, el('div', { text: 'Have the next songs ready' }), el('div', { cls: 'small muted', text: 'So music goes on if the other computer goes away' })), num('ahead', 0, 50), 'songs'),
        S.down.waiting ? el('div', { cls: 'line' }, el('div', { cls: 'w', text: `${many(S.down.waiting, 'song')} on the way` }), btn('Cancel', () => TwinDesk.call('down', { do: 'cancel' }))) : null),
    ];
    const top = $('panel').scrollTop; $('panel').replaceChildren(...kids.filter(Boolean)); $('panel').scrollTop = top;
  }
  const num = (k, min, max) => { const i = el('input', { type: 'number', min, max, value: ML.S.prefs[k], 'aria-label': k === 'limit' ? 'Gigabytes' : 'Songs', onchange: () => { run(TwinDesk.call('prefs', { [k]: i.value })); i.blur(); } }); i.style.width = '76px'; return i; };
  // old: the folder it takes the place of
  async function addFolder(old) {
    const p = await TwinDesk.call('pick'); if (!p) return;
    const x = await lib('look', p), holds = x.holds.filter((y) => !old || y !== old.path);
    const add = async () => { if (old) await lib('changeFolder', old.id, p); else await lib('addFolder', p, holds.length > 0); toast('Looking for music and videos. You can go on doing other things.'); if (ML.V.kind !== 'manage') ML.go(ML.home('manage')); };
    const slow = () => (x.cloud || x.network ? dialog(x.cloud ? 'That looks like a cloud drive' : 'That folder is on the network', [el('p', { text: `${p}. Reading its songs downloads part of every file, which can take very long and slow everything down. A folder on this computer’s own disks works much better.` })], [no(), yes('Add it anyway', add, true)]) : add());
    if (holds.length && !old) dialog('Add the bigger folder instead?', [el('p', { text: `${holds.join(', ')} ${holds.length === 1 ? 'is' : 'are'} in the library already, inside ${p}. The bigger folder takes ${holds.length === 1 ? 'its' : 'their'} place, with everything in it.` })], [no(), yes('Add it', slow)]); else await slow();
  }
  async function skip(f) {
    const name = f.path.split(/[\\/]/).filter(Boolean).pop() || '', t = await lib('tree', ML.S.me, name);
    const l = [...f.skip.map((x) => [x, true]), ...t.rows.map((r) => [r.name, false])];
    dialog('Subfolders', [el('p', { cls: 'muted', text: `Everything in ${f.path} is in the library, except the folders you leave out.` }), ...l.map(([x, off]) => el('div', { cls: 'line' }, el('div', { cls: 'w', text: x }), el('button', { cls: 'btn', type: 'button', text: off ? 'Take back' : 'Leave out', onclick: () => { $('dlg').close(); run(lib('skip', f.id, x, !off)); } }))), l.length ? null : el('p', { text: 'There are no folders in it.' })].filter(Boolean), [no('Close')]);
  }
  async function review() {
    const r = await run(lib('net.reviews', 0, 1)); if (!r) return;
    if (!r.rows.length) { $('dlg').close(); return toast('Nothing left to check.'); }
    const x = r.rows[0], pick = async (n) => { await run(lib('net.pick', x.song.i, n)); $('dlg').close(); review(); };
    dialog('Which one is it?', [el('p', {}, `${x.song.a ? `${x.song.a} – ` : ''}${x.song.t}`), el('p', { cls: 'small muted', text: `${x.file} · ${time(x.song.l)}` }), ...x.maybe.map((c, n) => el('button', { cls: 'btn pick', type: 'button', onclick: () => pick(n) }, el('div', { text: `${c.a} – ${c.t}` }), el('div', { cls: 'small muted', text: [c.b, c.y || '', c.l ? time(c.l) : ''].filter(Boolean).join(' · ') })))], [el('span', { cls: 'w muted small', text: `${r.total.toLocaleString()} left` }), no('Later'), el('button', { cls: 'btn', type: 'button', text: 'None of them', onclick: () => pick(-1) })]);
  }

  async function edit(ids, one) {
    const film = one ? one.v : ML.V.by.video, F = (film ? [['t', 'Title'], ['y', 'Year'], ['sh', 'Series'], ['sn', 'Season'], ['en', 'Episode'], ['a', 'Artist']] : [['t', 'Title'], ['a', 'Artist'], ['A', 'Album artist'], ['b', 'Album'], ['y', 'Year'], ['n', 'Track'], ['g', 'Genre']]).filter(([k]) => one || !['t', 'n', 'en'].includes(k)), I = {};
    const x = one || {};
    const kids = F.map(([k, name]) => { const i = I[k] = el('input', { type: ['y', 'n', 'sn', 'en'].includes(k) ? 'number' : 'text', value: x[k] || '', placeholder: one ? '' : 'As they are', min: 0, max: 9999 }); return el('label', {}, name, i); });
    dialog(one ? 'Edit details' : `Edit ${many(ids.length, 'song')}`, [el('p', { cls: 'muted', text: 'Kept in the library, on all your computers. The files aren’t changed.' }), ...kids], [no(), yes('Save', async () => { const p = {}; for (const [k] of F) { const v = I[k].value.trim(); if (one ? v !== String(x[k] || '') : v) p[k] = v; } if (Object.keys(p).length) await lib('edit', ids, p); })]);
  }
  async function info(id) {
    const x = await lib('info', id);
    dialog(x.t, [el('p', { cls: 'muted', text: [x.a, x.b, x.y || '', x.g].filter(Boolean).join(' · ') }), ...x.copies.map((c) => el('div', { cls: 'line' }, el('div', { cls: 'w' }, el('div', { text: nameOf(c.dev) }), el('div', { cls: 'small muted', text: `${c.f}/${c.F}` }), el('div', { cls: 'small muted', text: `${c.x.toUpperCase()} · ${c.k ? `${c.k} kbit/s · ` : ''}${size(c.s)}` })))), x.lists.length ? el('p', { cls: 'small muted', text: `In ${x.lists.map((l) => l.name).join(', ')}` }) : null].filter(Boolean),
      [x.e ? el('button', { cls: 'btn', type: 'button', text: 'Undo what was found online', onclick: async () => { $('dlg').close(); await run(lib('undoFound', [id])); } }) : null, no('Close')].filter(Boolean));
  }
  const ONLINE = 'Titles and artists of these songs are sent to MusicBrainz, a free music database. Nothing else is. It answers about one song a second.';
  function online(ids) { if (ML.S.summary.online.run) return toast('Already looking. See Manage.'); const start = () => { lib('net.start', ids); toast(Array.isArray(ids) ? `Looking for ${many(ids.length, 'song')}.` : 'Looking. You can go on doing other things.'); }; if (ML.S.summary.online.on && Array.isArray(ids)) return start(); return dialog('Find details online?', [el('p', { text: ONLINE })], [no(), yes('Find details', start)]); }

  Object.assign(ML, { panel, addFolder, edit, info, online });
})();
