// TwinDesk plugins. GPL-3.0, see LICENSE.
// Plain code that decides every step. The AI never reaches it: it only sees what the engine holds back.
'use strict';

// The tools that act, and every argument each may carry. An argument not listed can't be shown, so it is refused.
const ARGS = {
  click: ['app', 'element', 'description', 'x', 'y', 'option', 'double'],
  type_text: ['app', 'text', 'to', 'window'],
  press_key: ['app', 'key', 'keys', 'repeat', 'window'],
  scroll: ['app', 'element', 'direction', 'pages'],
  open_app: ['app', 'file', 'url', 'search'],
};
const ACTS = Object.keys(ARGS);
const SHOWN = 600; // what a phone notification takes

// Apps a job may never touch: they hold passwords, run commands, or could change these rules.
const BLOCKED = [/^fun\.brezza\.openskydive/, /twindesk/, /^com\.apple\.(terminal|keychainaccess|passwords|systempreferences|scripteditor2)$/,
  /^com\.googlecode\.iterm2$/, /^dev\.warp\./, /^net\.kovidgoyal\.kitty$/, /^com\.mitchellh\.ghostty$/, /^com\.1password\./, /^com\.agilebits\./, /^com\.bitwarden\./,
  /keepassx/, /^com\.dashlane\./, /^com\.lastpass\./, /alacritty$/, /wezterm$/, /^co\.zeit\.hyper$/,
  /^com\.apple\.(shortcuts|automator|screensharing|screencontinuity|remotedesktop)$/];
const blocked = (id) => BLOCKED.some((re) => re.test(String(id).toLowerCase()));

const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
// Every character that shows as nothing, except the one that only picks an emoji's colour form.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]|(?!\ufe0f)\p{Default_Ignorable_Code_Point}/u;
// OpenSkydive turns these spelled-out codes in typed text into key presses, which the question would not show.
const SPELLED = /\\(?:[ntr]|e(?![A-Za-z])|u001[bB]|x1[bB]|033)/;
// Keys that move or confirm and type nothing. A shortcut with Command or Control types nothing either.
const QUIET = /^((shift|option|alt|cmd|command|meta|super|ctrl|control)\+)*(up|down|left|right|return|enter|tab|escape|esc|page_?up|page_?down|home|end|backspace|delete|forward_?delete|f\d{1,2})$/i;
const SHORTCUT = /(^|\+)(cmd|command|meta|super|ctrl|control)\+./i;
const PASTE = /(^|\+)(cmd|command|meta|super|ctrl|control)\+((shift|option|alt)\+)*v$/i;
// Return or a delete key with Command or Control: most often sends or deletes.
const FINAL = /(^|\+)(cmd|command|meta|super|ctrl|control)\+((shift|option|alt)\+)*(return|enter|backspace|delete|forward_?delete)$/i;
const word = (v) => typeof v === 'string' && v.length > 0;
const visible = (s) => String(s).replace(/\n/g, ' ⏎ ').replace(/\t/g, ' ⇥ ');

// Strings only, however deep, checked for characters that could disguise what is shown.
const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);

function describe(name, a, target) {
  const q = (s) => `“${visible(s)}”`;
  if (name === 'type_text') return `Type ${q(a.text)}${a.to ? ` to ${q(a.to)}` : ''}${a.window ? ` in window ${q(a.window)}` : ''}`;
  if (name === 'press_key') {
    const keys = a.keys ? a.keys.join(', ') : a.key;
    return `Press ${visible(keys)}${a.repeat > 1 ? `, ${a.repeat} times` : ''}${a.window ? ` in window ${q(a.window)}` : ''}`;
  }
  if (name === 'scroll') return `Scroll ${visible(a.direction)}${a.pages ? `, ${a.pages} pages` : ''} at item ${a.element}`;
  if (name === 'open_app') return `Open the app${a.file ? ` with file ${q(a.file)}` : ''}${a.url ? ` at ${q(a.url)}` : ''}${a.search ? ` searching ${q(a.search)}` : ''}`;
  const where = word(a.description) ? q(a.description)
    : Number.isInteger(a.element) ? (target ? q(target) : `item ${a.element} (the engine did not say what it is)`)
      : `the point ${Number(a.x)}, ${Number(a.y)} (the engine did not say what is there)`;
  return `${a.double === true ? 'Double-click' : 'Click'} ${where}${a.option ? `, choose ${q(a.option)}` : ''}`;
}

// → {verdict: 'stop' | 'deny', why} or {verdict: 'ask', card}. `apps` is [{id, name}] the person picked.
function judge(step, { apps, locked, present }) {
  if (locked !== false) return { verdict: 'stop', why: 'locked' };
  if (present !== true) return { verdict: 'stop', why: 'phone_lost' };
  const s = step || {};
  if (typeof s.approval_id !== 'string' || !s.approval_id || typeof s.name !== 'string' || !s.args || typeof s.args !== 'object' || Array.isArray(s.args)) return { verdict: 'stop', why: 'unknown_state' };
  const deny = (why) => ({ verdict: 'deny', why });
  if (!ACTS.includes(s.name)) return deny('unknown action');
  const app = apps.find((x) => same(x.id, s.app) && same(x.id, s.args.app));
  if (!app || blocked(app.id)) return deny('an app you did not pick');
  if (Object.keys(s.args).some((k) => !ARGS[s.name].includes(k))) return deny('it carries something that can’t be shown');
  if (strings(s.args).concat(strings(s.target)).some((x) => HIDDEN.test(x))) return deny('hidden characters');
  const warnings = [];
  if (s.name === 'click') {
    // As the engine reads it: exactly one way of saying where. Anything else could show one and click another.
    const ways = [Number.isInteger(s.args.element), word(s.args.description), Number.isFinite(s.args.x) && Number.isFinite(s.args.y)];
    if (ways.filter(Boolean).length !== 1) return deny('it doesn’t say clearly where to click');
  }
  if (s.name === 'click' && word(s.args.description)) warnings.push('Those are the AI’s own words. The exact spot is chosen after you allow.');
  if (s.name === 'type_text') {
    if (typeof s.args.text !== 'string') return deny('no text');
    if (s.secure_field === true || /secure text field/i.test(String(s.target || ''))) return deny('password box');
    if (SPELLED.test(s.args.text)) return deny('the text has codes that would press keys');
    // The engine's "no" is not proof: it also says it when it never read the screen.
    warnings.push('Can’t be sure this is not a password box.');
    if (/[\t\n]/.test(s.args.text)) warnings.push('⇥ and ⏎ are pressed as Tab and Return, and one more Return may follow.');
  }
  if (s.name === 'press_key') {
    // As the engine reads it: `key`, or a list in `keys` that is not empty, never both.
    const one = word(s.args.key), list = Array.isArray(s.args.keys) && s.args.keys.length > 0 && s.args.keys.every(word);
    if (one === list) return deny('no clear key');
    const keys = list ? s.args.keys : [s.args.key];
    // Other keys are typing by another road, and the engine says nothing about password boxes here.
    if (keys.some((k) => !QUIET.test(k) && !SHORTCUT.test(k))) warnings.push('This may type characters. Can’t tell if it is a password box.');
    if (keys.some((k) => PASTE.test(k))) warnings.push('This pastes whatever is on the Mac’s clipboard.');
    if (keys.some((k) => FINAL.test(k))) warnings.push('This shortcut often sends or deletes.');
  }
  if (s.name === 'open_app' && (s.args.url || s.args.file || s.args.search)) warnings.push('Opening a link, a file or a search can send data.');
  const warning = warnings.join('\n');
  // Show the keys the engine will press: it ignores a `keys` list that is empty or not all names.
  const usable = Array.isArray(s.args.keys) && s.args.keys.length > 0 && s.args.keys.every(word);
  const args = s.name === 'press_key' && !usable ? { ...s.args, keys: undefined } : s.args;
  const action = describe(s.name, args, typeof s.target === 'string' ? s.target : '');
  const text = [`In ${app.name} (${app.id})`, action, warning].filter(Boolean).join('\n');
  if (text.length > SHOWN) return deny('too long to show in full on your phone');
  return { verdict: 'ask', card: { id: s.approval_id, kind: s.name, appId: app.id, app: app.name, action, warning, text } };
}

// Only a clear true is yes.
const allowed = (answer) => answer === true;

// What history keeps of a step: never what was typed.
const record = (step) => {
  const a = (step && step.args) || {};
  const typed = [a.text, a.key, ...(Array.isArray(a.keys) ? a.keys : [])].filter((x) => typeof x === 'string').join('');
  return { kind: String((step && step.name) || '?').slice(0, 20), length: typed.length };
};

module.exports = { judge, allowed, record, blocked, ACTS, SHOWN };
