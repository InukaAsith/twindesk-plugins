// TwinDesk plugins. GPL-3.0, see LICENSE. The phone's page. Text is only ever set as text.
'use strict';

const $ = (id) => document.getElementById(id);
const phone = TwinDesk.phone;
const picked = new Set();
const canRecord = !!(phone && phone.can('record')), canSpeak = !!(phone && phone.can('voice'));
let apps = [], loaded = false, question = '', arming = 0, sure = false;
let fluid = false, talking = false, unheard = false; // FluidVoice is there; recording; the last Talk gave no words
let last = null, away = false, open = false; // the last state; the finished job is put away; its steps are shown

// TwinDesk's look: light or dark, and the accent with what reads on it (as the app does).
const look = TwinDesk.look, root = typeof document !== 'undefined' && document.documentElement;
if (look && root) {
  root.className = look.dark ? 'dark' : 'light';
  if (/^#[0-9a-f]{6}$/i.test(look.accent)) {
    const [r, g, b] = [1, 3, 5].map((i) => (parseInt(look.accent.slice(i, i + 2), 16) / 255) ** 2.2);
    root.style.setProperty('--accent', look.accent);
    root.style.setProperty('--on-accent', 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#10151c' : '#fff');
  }
}

const ALL = 'Allow all for this job';
const SURE = 'Tap again: no more questions';

const fail = (e) => { $('error').textContent = e ? String(e.message || e) : ''; };
const call = (op, args) => TwinDesk.call(op, args).catch((e) => { fail(e); throw e; });

const NAMES = { running: 'Working', done: 'Done', error: 'Ended with a problem', stopped: 'Stopped', timeout: 'Out of time' };
const STEPS = { observe: 'Looked', wait_for: 'Waited', click: 'Click', type_text: 'Typing', press_key: 'Key press', scroll: 'Scroll', open_app: 'Open app' };

// Talk when this phone can record and FluidVoice is on the Mac; else, or once it failed, the phone's own Speak.
function voiceButtons() {
  $('talk').hidden = !(canRecord && fluid);
  $('voice').hidden = !(canSpeak && ($('talk').hidden || unheard));
  $('talkRow').hidden = $('talk').hidden && $('voice').hidden;
}
const add = (words) => { $('task').value = `${$('task').value} ${words}`.trim(); }; // read it before pressing Start

async function talk() {
  if (talking) return phone.stopRecord().catch(fail);
  talking = true;
  fail();
  $('talk').textContent = 'Stop and show the words';
  $('start').disabled = true;
  try {
    const sound = await phone.record();
    if (sound && sound.audio) {
      $('talk').disabled = true;
      $('talk').textContent = 'Turning it into words';
      const { text } = await TwinDesk.call('hear', { audio: sound.audio });
      unheard = !text;
      if (text) add(text); else fail('No words were heard. Try again, or use the mic on your keyboard.');
    }
  } catch (e) {
    unheard = true;
    const why = String((e && e.message) || e);
    fail(why.includes('keyboard') ? why : `${why} You can use the mic on your keyboard.`);
  }
  talking = false;
  $('talk').disabled = $('start').disabled = false;
  $('talk').textContent = 'Talk';
  voiceButtons();
}

function drawApps() {
  const find = $('find').value.toLowerCase();
  $('apps').replaceChildren(...apps.filter((a) => picked.has(a.id) || a.name.toLowerCase().includes(find)).map((a) => {
    const label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = picked.has(a.id);
    box.onchange = () => {
      if (box.checked && picked.size >= 8) box.checked = false;
      else if (box.checked) picked.add(a.id); else picked.delete(a.id);
      drawPicked();
    };
    label.append(box, a.name);
    return label;
  }));
  drawPicked();
}
const drawPicked = () => { $('picked').textContent = apps.filter((a) => picked.has(a.id)).map((a) => a.name).join(', ') || 'None picked'; };

async function load() {
  loaded = true;
  TwinDesk.call('voice').then((v) => { fluid = !!(v && v.ready); voiceButtons(); }, () => {});
  try {
    apps = await call('apps');
    drawApps();
    const about = await call('about');
    $('model').textContent = about && about.model ? `Model: ${about.model} (${about.provider})` : 'The Mac could not say which model is chosen.';
  } catch { loaded = false; }
}

// What is on the screen: the form, or the job (running, or finished until "New job").
function draw() {
  const s = last, job = s.job, running = !!job && job.state === 'running';
  if (running) away = false;
  const shown = !!job && !away;
  $('off').hidden = s.on;
  $('busy').hidden = !s.busy;
  $('new').hidden = !s.on || s.busy || shown;
  $('job').hidden = !shown;
  $('title').textContent = !shown ? 'OpenSkydive' : NAMES[job.state] || job.state;
  $('sub').textContent = shown ? 'Nothing is clicked until you allow it.' : 'Tell your Mac what to do.';
  $('sub').hidden = !s.on || s.busy || (shown && (!running || job.allowingAll));
  if (!job) return;
  const why = [job.why, job.refused && running ? `A step was refused: ${job.refused}.` : ''].filter(Boolean).join(' ');
  $('why').textContent = why;
  $('answer').textContent = job.text;
  $('result').hidden = running ? !(why || job.text) : false;
  $('ok').hidden = job.state !== 'done';
  $('bad').hidden = job.state === 'done';
  $('stepsCard').hidden = !job.steps.length;
  $('count').textContent = String(job.steps.length);
  $('show').hidden = running;
  $('show').textContent = open ? 'Hide' : 'Show';
  $('steps').hidden = !(running || open);
  $('stop').hidden = !running;
  $('again').hidden = running || !s.on || s.busy;
  $('allOn').hidden = !(running && job.allowingAll);
}

function show(s) {
  const job = s.job, running = job && job.state === 'running';
  last = s;
  if (running) open = false;
  if (s.on && !loaded) load();
  if (!s.on) loaded = false;
  const q = running ? job.question : null;
  $('ask').hidden = !q;
  if (q && q.id !== question) {
    // A moment before it can be pressed, so a tap meant for the last question does not answer this one.
    $('allow').disabled = $('deny').disabled = $('all').disabled = true;
    clearTimeout(arming);
    arming = setTimeout(() => { $('allow').disabled = $('deny').disabled = $('all').disabled = false; }, 1000);
    sure = false;
    $('all').textContent = ALL;
    $('askApp').textContent = q.app;
    $('askId').textContent = q.appId;
    $('askAction').textContent = q.action;
    $('askWarn').textContent = q.warning;
    $('askWarn').hidden = !q.warning;
    if (phone) phone.haptic('heavy');
  }
  question = q ? q.id : '';
  draw();
  if (!job) return;
  $('steps').replaceChildren(...job.steps.map((x) => {
    const li = document.createElement('li');
    li.textContent = `${STEPS[x.name] || x.name}${x.state === 'failed' ? ' (not done)' : ''}`;
    if (x.state === 'failed') li.className = 'failed';
    return li;
  }));
}

async function answer(allow, all) {
  const id = question;
  if (!id) return;
  $('allow').disabled = $('deny').disabled = $('all').disabled = true; // one answer
  await call('answer', all ? { id, allow, all } : { id, allow });
}

$('allow').onclick = () => answer(true);
$('deny').onclick = () => answer(false);
$('all').onclick = () => { // two taps: after it, only Stop takes it back
  if (sure) return answer(true, true);
  sure = true;
  $('all').textContent = SURE;
};
$('stop').onclick = () => call('stop');
$('find').oninput = drawApps;
$('pick').onclick = () => {
  $('drawer').hidden = !$('drawer').hidden;
  $('pick').textContent = $('drawer').hidden ? 'Pick' : 'Close';
};
$('show').onclick = () => { open = !open; draw(); };
$('again').onclick = () => { away = true; open = false; fail(); draw(); };
$('new').onsubmit = async (e) => {
  e.preventDefault();
  fail();
  await call('start', { instruction: $('task').value, apps: [...picked] });
  away = false; // it may have ended before the page saw it running
  if (last) draw();
};
$('talk').onclick = talk;
$('voice').onclick = async () => {
  try {
    const said = await phone.voice();
    if (said) add(said);
  } catch (e) { fail(e); }
};
voiceButtons();
TwinDesk.onState(show);
