// Claude Code PreToolUse hook: blocks agent actions that leak secrets or rewrite shared history. Exit 2 blocks and tells the agent why.
import { readFileSync } from 'node:fs';

const event = JSON.parse(readFileSync(0, 'utf8') || '{}');
const input = event.tool_input ?? {};
const block = reason => { console.error(`factory guard: ${reason}`); process.exit(2); };

const SECRET_FILE = /(^|\/)\.secret(\.local)?$|(^|\/)\.env(\.[^/]*)?$/;
const path = String(input.file_path ?? input.path ?? '');
if (['Write', 'Edit', 'MultiEdit'].includes(event.tool_name) && SECRET_FILE.test(path) && !path.endsWith('.example')) {
  block(`${path} holds keys or deploy settings; ask the person to edit it.`);
}

if (event.tool_name === 'Bash') {
  const command = String(input.command ?? '');
  const rules = [
    [/git\s+push\b[^\n]*(--force\b|-f\b|--force-with-lease)/, 'force-pushing rewrites shared history.'],
    [/git\s+push\b[^\n]*\b(main|master)\b/, 'push a branch and open a pull request; main changes only through the gate.'],
    [/git\s+add\b[^\n]*(\.secret|\.env)(?!\.example)/, 'secret and env files are never committed.'],
    [/--no-verify\b/, 'the gate is not skipped.'],
    [/firebase\s+deploy|release(:web)?\b/, 'deploys go through the deploy skill with the person\'s approval.'],
  ];
  for (const [pattern, reason] of rules) if (pattern.test(command)) block(reason);
}
