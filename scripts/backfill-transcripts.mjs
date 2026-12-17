// Copy Claude Code transcripts of this project (also ones written before the hooks existed)
// from ~/.claude/projects/*/*.jsonl into logs/sessions/, with the same naming and redaction as the hook.
// A transcript belongs to this project if one of its entries has a "cwd" inside this repository.
// Usage: npm run log:backfill
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveTranscript } from '../.claude/hooks/lib/logging.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin';

function normalize(p) {
  // Git Bash style /c/Foo -> C:/Foo
  let s = String(p).replace(/^\/([a-zA-Z])(\/|$)/, (_, d) => `${d}:/`);
  s = path.resolve(s).replace(/\\/g, '/').replace(/\/+$/, '');
  return caseInsensitive ? s.toLowerCase() : s;
}

const repo = normalize(root);
const isInRepo = (cwd) => {
  const n = normalize(cwd);
  return n === repo || n.startsWith(repo + '/');
};

/** Returns the session id if the transcript belongs to this repo, otherwise null. */
function matchTranscript(file) {
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    if (!line.includes('"cwd"')) continue;
    try {
      const e = JSON.parse(line);
      if (typeof e.cwd === 'string' && isInRepo(e.cwd)) {
        return e.sessionId ?? path.basename(file, '.jsonl');
      }
    } catch {
      // ignore malformed lines
    }
  }
  return null;
}

const configDir = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
const projectsDir = path.join(configDir, 'projects');

let copied = 0;
let scanned = 0;
let dirs = [];
try {
  dirs = fs.readdirSync(projectsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
} catch {
  console.error(`No Claude Code projects folder found at ${projectsDir}`);
  process.exit(0);
}

for (const dir of dirs) {
  const dirPath = path.join(projectsDir, dir.name);
  for (const f of fs.readdirSync(dirPath)) {
    if (!f.endsWith('.jsonl')) continue;
    const file = path.join(dirPath, f);
    scanned++;
    try {
      const sessionId = matchTranscript(file);
      if (!sessionId) continue;
      const dest = saveTranscript(file, sessionId, root);
      copied++;
      console.log(`copied ${path.relative(root, dest)}`);
    } catch (err) {
      console.error(`skipped ${file}: ${err.message}`);
    }
  }
}
console.log(`Scanned ${scanned} transcript(s), copied ${copied} into logs/sessions/.`);
