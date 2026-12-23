// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents: what to paste into each agent so that it finds TwinDesk. Text only.
//   recipes({url, token, cmd, args, env, name}) → [{id, label, hint, text}]
//     cmd, args, env: how the stdio bridge is started (bridge(), below). token '': the agent asks to be added.
'use strict';

const fs = require('fs');
const path = require('path');

const json = (v) => JSON.stringify(v, null, 2);
const toml = (v) => JSON.stringify(String(v)); // a basic string is escaped the same way
// One argument of a command line, for the shells of this system.
const quote = (v, win) => (/^[\w@%+=:,./\\-]+$/.test(v) && !(win && /%/.test(v)) ? v : win ? `"${v.replace(/"/g, '\\"')}"` : `'${v.replace(/'/g, "'\\''")}'`);

// TwinDesk's own program runs the bridge, so nothing has to be installed. An AppImage is started by its file: what
// it runs from is another place each time.
function bridge(file, { exec = process.execPath, appImage = process.env.APPIMAGE } = {}) {
  return { cmd: appImage && path.isAbsolute(appImage) && fs.existsSync(appImage) ? appImage : exec, args: [file], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

function recipes({ url, token, cmd, args, env, name, win = process.platform === 'win32' }) {
  const own = token ? { ...env, TWINDESK_TOKEN: token } : env;
  const all = token ? args : [...args, '--name', name];
  const stdio = { command: cmd, args: all, env: own };
  const line = [cmd, ...all].map((x) => quote(x, win)).join(' ');
  const head = { Authorization: `Bearer ${token}` };
  if (!token) {
    return [
      { id: 'claude-code', label: 'Claude Code', hint: 'Run it in a terminal', text: `claude mcp add --scope user twindesk ${Object.entries(own).map(([k, v]) => `-e ${k}=${v}`).join(' ')} -- ${line}` },
      { id: 'codex', label: 'Codex', hint: 'Add it to ~/.codex/config.toml', text: codex(stdio) },
      { id: 'stdio', label: 'Claude Desktop, Cursor and others', hint: 'Add it to the agent’s MCP settings (mcpServers)', text: json({ mcpServers: { twindesk: stdio } }) },
    ];
  }
  return [
    { id: 'claude-code', label: 'Claude Code', hint: 'Run it in a terminal', text: `claude mcp add --scope user --transport http twindesk ${url} --header "Authorization: Bearer ${token}"` },
    { id: 'claude-desktop', label: 'Claude Desktop', hint: 'Settings, Developer, Edit Config: claude_desktop_config.json. Then restart it', text: json({ mcpServers: { twindesk: stdio } }) },
    { id: 'cursor', label: 'Cursor', hint: 'Add it to ~/.cursor/mcp.json', text: json({ mcpServers: { twindesk: { url, headers: head } } }) },
    { id: 'codex', label: 'Codex', hint: 'Add it to ~/.codex/config.toml', text: `[mcp_servers.twindesk]\nurl = ${toml(url)}\nhttp_headers = { Authorization = ${toml(`Bearer ${token}`)} }\ntool_timeout_sec = 330\n` },
    { id: 'vscode', label: 'VS Code (Copilot)', hint: 'Add it to ~/.copilot/mcp-config.json', text: json({ mcpServers: { twindesk: { type: 'http', url, headers: head, tools: ['*'] } } }) },
    { id: 'vscode-old', label: 'VS Code, its own mcp.json', hint: 'MCP: Open User Configuration', text: json({ servers: { twindesk: { type: 'http', url, headers: head } } }) },
    { id: 'http', label: 'Another agent, by address', hint: 'MCP over Streamable HTTP', text: `${url}\nAuthorization: Bearer ${token}\n` },
    { id: 'stdio', label: 'Another agent, by command', hint: 'MCP over stdio', text: json({ mcpServers: { twindesk: stdio } }) },
  ];
}
const codex = (s) => `[mcp_servers.twindesk]\ncommand = ${toml(s.command)}\nargs = [${s.args.map(toml).join(', ')}]\ntool_timeout_sec = 330\n\n[mcp_servers.twindesk.env]\n${Object.entries(s.env).map(([k, v]) => `${k} = ${toml(v)}\n`).join('')}`;

module.exports = { recipes, bridge };
