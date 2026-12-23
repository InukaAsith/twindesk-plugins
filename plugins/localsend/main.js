// TwinDesk plugins. GPL-3.0, see LICENSE.
// LocalSend: files and text to and from devices that speak the LocalSend protocol (github.com/localsend/protocol),
// written from its specification, v2.2 with v1. What it does is in lib/app.js; nothing is on the network until the
// page is open, receiving is switched on or something is shared.
'use strict';

exports.activate = (ctx) => require('./lib/app.js').start(ctx);
