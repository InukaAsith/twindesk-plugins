// TwinDesk plugins. GPL-3.0, see LICENSE.
// The sign shown while an agent works: who, what, and Stop.
'use strict';

const $ = (id) => document.getElementById(id);
TwinDesk.onState((s) => {
  if (!s || !s.working) return;
  $('who').textContent = s.working.who;
  $('what').textContent = s.working.what;
});
$('stop').onclick = () => { $('stop').disabled = true; TwinDesk.call('stop').catch(() => {}); };
