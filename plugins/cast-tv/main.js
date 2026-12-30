// TwinDesk plugins. GPL-3.0, see LICENSE.
// Cast to TV: discover DLNA renderers on the local network and cast local media files or URLs with playback controls.
// Nothing runs on the network until you press Find TVs or Cast.
'use strict';

exports.activate = (ctx) => require('./lib/app.js').start(ctx);
