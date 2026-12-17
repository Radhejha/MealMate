// UserPromptSubmit hook: append every prompt to logs/prompts/YYYY-MM-DD.jsonl (local date).
// Must never block the prompt: all errors are swallowed, exit code is always 0, nothing is printed
// (stdout of a UserPromptSubmit hook would be added to Claude's context).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { projectDir, localDate, isoWithOffset, readStdin, redact } from './lib/logging.mjs';

function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim() || null;
  } catch {
    return null;
  }
}

try {
  const input = JSON.parse((await readStdin()) || '{}');
  const root = projectDir();
  const now = new Date();
  const entry = {
    timestamp: isoWithOffset(now),
    session_id: input.session_id ?? null,
    prompt: input.prompt ?? '',
    git_branch: git(['symbolic-ref', '--short', 'HEAD'], root),
    git_commit: git(['rev-parse', '--short', 'HEAD'], root),
  };
  const dir = path.join(root, 'logs', 'prompts');
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${localDate(now)}.jsonl`), redact(JSON.stringify(entry), root) + '\n', 'utf8');
} catch {
  // never block the prompt
}
process.exit(0);
