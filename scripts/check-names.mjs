// Fails when a name from before the `qd` rename is left in a tracked file: `qcli`, `cli-server`, `Qodalis.Cli`,
// `qodalis_cli` (case-insensitive). Exceptions live in scripts/check-names.allow: whole files (`file <path> <reason>`,
// a path ending in `/` is a folder), tokens that belong to the web CLI, not mcp-cli (`token <text> <reason>`, matched
// as a whole word: `@qodalis/cli-server` does not excuse `@qodalis/cli-server-node`) and single lines of a file that
// explain an old name (`line <path> <text the line contains> <reason>`).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN = /qcli|cli-server|Qodalis\.Cli|qodalis_cli/i;

const files = [];
const tokens = [];
const allowedLines = [];
for (const raw of readFileSync(join(root, 'scripts', 'check-names.allow'), 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const [kind, value, extra] = line.split(/\s+/);
  if (kind === 'line') allowedLines.push({ path: value, text: extra });
  else if (kind === 'file') files.push(value);
  else if (kind === 'token') tokens.push(value);
  else throw new Error(`check-names.allow: unknown entry "${line}"`);
}

const allowedFile = (path) => files.some((f) => (f.endsWith('/') ? path.startsWith(f) : path === f));
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 1 << 28 }).toString().split('\0').filter(Boolean);

const failures = [];
for (const path of tracked) {
  if (allowedFile(path) || /\.(webp|png|jpe?g|gif|ico|woff2?|ttf|wasm|pdf)$/i.test(path)) continue;
  let text;
  try { text = readFileSync(join(root, path), 'utf8'); } catch { continue; }
  if (text.includes('\0')) continue;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    let rest = line;
    if (allowedLines.some((l) => l.path === path && line.includes(l.text))) return;
    for (const token of tokens) rest = rest.replace(new RegExp(`${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'), '');
    // A regular expression escapes its dots: `Qodalis\.Cli` is `Qodalis.Cli`
    if (FORBIDDEN.test(rest.replace(/\\/g, '')) || FORBIDDEN.test(path)) failures.push(`${path}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}

if (failures.length) {
  console.error(`Names from before the qd rename (${failures.length}):\n${failures.slice(0, 60).join('\n')}`);
  process.exit(1);
}
console.log(`check-names: ${tracked.length} files, no old names.`);
