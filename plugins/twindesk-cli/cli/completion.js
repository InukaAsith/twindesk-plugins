// TwinDesk plugins. GPL-3.0, see LICENSE.
// Completion: each shell hands over the words so far and gets back what may come next, one a line.
'use strict';

const { COMMANDS, SIDES, Usage, optionsOf } = require('./args.js');

const SCRIPTS = {
  bash: `# Add to ~/.bashrc: eval "$(twindesk completion bash)"
_twindesk() {
  local IFS=$'\\n' cur="\${COMP_WORDS[COMP_CWORD]}" i
  COMPREPLY=($(twindesk __complete "\${COMP_WORDS[@]:1:COMP_CWORD}" 2>/dev/null))
  for i in "\${!COMPREPLY[@]}"; do COMPREPLY[$i]=$(printf '%q' "\${COMPREPLY[$i]}"); done
}
complete -o default -F _twindesk twindesk`,
  zsh: `# Add to ~/.zshrc after compinit: eval "$(twindesk completion zsh)"
_twindesk() {
  local -a found
  found=("\${(@f)$(twindesk __complete "\${(@)words[2,CURRENT]}" 2>/dev/null)}")
  [[ -n "$found[1]" ]] && compadd -Q -- "\${(@q)found}" || _files
}
compdef _twindesk twindesk`,
  fish: `# Save as ~/.config/fish/completions/twindesk.fish
function __twindesk_complete
  set -l words (commandline -opc) (commandline -ct)
  twindesk __complete $words[2..-1] 2>/dev/null
end
complete -c twindesk -a '(__twindesk_complete)'`,
  powershell: `# Add to your $PROFILE: twindesk completion powershell | Out-String | Invoke-Expression
Register-ArgumentCompleter -Native -CommandName twindesk -ScriptBlock {
  param($word, $ast, $at)
  $said = @($ast.CommandElements | Select-Object -Skip 1 | Where-Object { $_.Extent.EndOffset -lt $at -or ($word -eq '' -and $_.Extent.EndOffset -le $at) } | ForEach-Object { if ($_ -is [System.Management.Automation.Language.StringConstantExpressionAst]) { $_.Value } else { $_.Extent.Text } })
  $now = if ($word) { $word.Trim([char]39, [char]34) } else { '+' }
  twindesk __complete @said $now 2>$null | ForEach-Object {
    $text = if ($_ -match '[^\\w.,:/\\\\-]') { [string][char]39 + $_.Replace([string][char]39, [string][char]39 * 2) + [string][char]39 } else { $_ }
    [System.Management.Automation.CompletionResult]::new($text, $_, 'ParameterValue', $_)
  }
}`,
};
function script(shell) {
  if (!Object.hasOwn(SCRIPTS, shell || '')) throw new Usage('completion bash, zsh, fish or powershell');
  return SCRIPTS[shell];
}

// words: what stands after twindesk, the last one being typed ('+' from PowerShell: nothing typed yet, which it can't pass on).
async function next(words, open) {
  const typed = words.length ? words[words.length - 1] : '', cur = typed === '+' ? '' : typed, before = words.slice(0, -1);
  const fit = (list) => [...new Set(list)].filter((x) => x && x.toLowerCase().startsWith(cur.toLowerCase()) && !/[\u0000-\u001f\u007f-\u009f]/.test(x));
  if (!before.length) return fit(Object.keys(COMMANDS));
  const name = before[0], c = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
  if (!c) return [];
  const o = optionsOf(name);
  const ask = async (what, ...a) => { const api = await open(); try { return await api.call(what, ...a); } finally { api.close(); } };
  const names = async () => (await ask('devices')).map((d) => d.name || d.id);
  const prev = /^--/.test(before[before.length - 1]) ? before[before.length - 1].slice(2) : '';
  if (prev && Object.hasOwn(o, prev) && o[prev].value) {
    if (o[prev].words) return fit(o[prev].words);
    if (prev === 'device' || prev === 'to') return fit(await names());
    return prev === 'monitor' ? fit((await ask('monitors')).filter((m) => !m.device).map((m) => m.id)) : [];
  }
  if (cur.startsWith('-')) return fit(Object.keys(o).map((k) => `--${k}`));
  const said = [];
  for (let i = 1; i < before.length; i++) { const k = before[i].replace(/^--/, ''); if (before[i].startsWith('--')) { if (Object.hasOwn(o, k) && o[k].value) i++; } else said.push(before[i]); }
  const { GROUPS } = require('./commands.js');
  const values = async (p) => { const s = (await ask('list')).find((x) => x.path === p); return !s ? [] : s.type === 'switch' ? (s.offOnly ? ['off'] : ['on', 'off']) : s.options ? s.options.map((v) => (v === '' ? 'none' : String(v))) : []; };
  if (Object.hasOwn(GROUPS, name)) return fit(said.length === 0 ? [...Object.keys(GROUPS[name]), ...(name === 'mouse' ? ['lock'] : [])] : said.length > 1 ? [] : said[0] === 'lock' && name === 'mouse' ? ['on', 'off'] : await values(GROUPS[name][said[0]]));
  if (name === 'help') return said.length ? [] : fit(Object.keys(COMMANDS));
  if (name === 'watch') return fit(await ask('events.names'));
  if (['connect', 'disconnect'].includes(name)) return said.length ? [] : fit(await names());
  if (!said.length) return Array.isArray(c.words && c.words[0]) ? fit(c.words[0]) : [];
  if (name === 'settings') {
    if (['get', 'set', 'reset'].includes(said[0]) && (said.length === 1 || said[0] === 'reset')) return fit((await ask('list')).map((s) => s.path));
    return said[0] === 'set' && said.length === 2 ? fit(await values(said[1])) : [];
  }
  if (name === 'layout') {
    if (['load', 'apply', 'delete'].includes(said[0])) { try { return fit(Object.keys(JSON.parse(require('fs').readFileSync(require('path').resolve(__dirname, '..', '..', '..', 'plugin-data', 'twindesk-cli', 'layouts.json'), 'utf8')))); } catch (_) { return []; } }
    if (said[0] === 'skip') return fit(['on', 'off']);
    if (said[0] !== 'set') return [];
    return fit(said.length === 1 ? [...SIDES, 'this', ...await names()] : said.length === 2 ? [...(SIDES.includes(said[1]) ? ['of'] : SIDES)] : said[said.length - 1] === 'of' ? ['this', ...await names()] : said.length === 3 ? ['of'] : []);
  }
  if (name === 'kvm') return said[0] === 'to' && said.length === 1 ? fit(await names()) : [];
  if (name === 'plugins') return said[0] !== 'list' && said.length === 1 ? fit((await ask('plugins.list')).map((p) => p.id)) : [];
  if (name === 'actions') return said[0] === 'run' && said.length === 1 ? fit((await ask('actions.catalog')).map((a) => a.id)) : [];
  return [];
}
async function complete(words, open, write) {
  try { const list = await next(words, open); if (list.length) await write(list.join('\n') + '\n'); } catch (_) { /* no completion then */ }
}

module.exports = { script, complete, next };
