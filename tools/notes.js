// The text of a plugin's release: node tools/notes.js <id>-<version>. What it is, what's new, and where its page is.
'use strict';
const fs = require('fs');
const path = require('path');
const id = String(process.argv[2]).replace(/-\d+\.\d+\.\d+.*$/, '');
const dir = path.join(__dirname, '../plugins', id);
const m = JSON.parse(fs.readFileSync(path.join(dir, 'twindesk-plugin.json'), 'utf8'));
const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
const picture = (/^!\[.*\]\(https:.*\)$/m.exec(read('README.md')) || [''])[0];
console.log([m.description, picture, read('CHANGES.md').trim(), m.homepage && `[About this plugin](${m.homepage})`, 'Install it in TwinDesk: General › Plugins & Modules › Open › Browse.'].filter(Boolean).join('\n\n'));
