// Shared helpers for the AI collaboration logging (hooks + scripts).
// Plain Node.js ESM, no dependencies, works on Windows, macOS and Linux.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root: $CLAUDE_PROJECT_DIR if set, otherwise derived from this file's location. */
export function projectDir() {
  if (process.env.CLAUDE_PROJECT_DIR) return path.resolve(process.env.CLAUDE_PROJECT_DIR);
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

const pad = (n) => String(n).padStart(2, '0');

/** Local date as YYYY-MM-DD. */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ISO 8601 timestamp in local time with timezone offset, e.g. 2026-12-17T23:40:03.439+01:00 */
export function isoWithOffset(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return (
    `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${ms}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** Read all of stdin as a string (resolves with '' if there is none). */
export function readStdin(timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    const done = () => resolve(data);
    const timer = setTimeout(done, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (data += c));
    process.stdin.on('end', () => { clearTimeout(timer); done(); });
    process.stdin.on('error', () => { clearTimeout(timer); done(); });
  });
}

const SECRET_ENV_KEYS = ['SPOONACULAR_API_KEY', 'GEMINI_API_KEY'];

/** Values of the secret keys from <root>/.env (only non-empty ones). */
function secretValuesFromEnv(root) {
  const values = [];
  try {
    const text = fs.readFileSync(path.join(root, '.env'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || !SECRET_ENV_KEYS.includes(m[1])) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (v.length >= 4) values.push(v);
    }
  } catch {
    // no .env -> nothing to redact from it
  }
  return values;
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Redact secrets from a piece of text:
 *  - values of SPOONACULAR_API_KEY / GEMINI_API_KEY found in .env
 *  - Google API keys (strings starting with "AIza")
 *  - apiKey=... / api_key=... / key=... query parameters (values of 8+ characters)
 *  - XYZ_API_KEY=value assignments (values of 8+ characters)
 */
export function redact(text, root = projectDir()) {
  if (!text) return text;
  let out = text;
  for (const v of secretValuesFromEnv(root)) {
    out = out.replace(new RegExp(escapeRegExp(v), 'g'), '[REDACTED]');
  }
  out = out.replace(/AIza[0-9A-Za-z_\-]{10,}/g, '[REDACTED]');
  out = out.replace(/\b(api[_-]?key|key)=(?!\[REDACTED\])[A-Za-z0-9_\-.~%+/]{8,}/gi, '$1=[REDACTED]');
  out = out.replace(/\b([A-Z0-9_]*API_KEY)(\s*=\s*)(?!\[REDACTED\])[A-Za-z0-9_\-.~%+/]{8,}/g, '$1$2[REDACTED]');
  return out;
}

/** Existing logs/sessions file for this session (any date), or null. */
export function findSessionFile(sessionsDir, sessionId) {
  try {
    const hit = fs.readdirSync(sessionsDir).find((f) => f.endsWith(`_${sessionId}.jsonl`));
    return hit ? path.join(sessionsDir, hit) : null;
  } catch {
    return null;
  }
}

/** Local date (YYYY-MM-DD) of the first entry with a timestamp in a transcript, or null. */
export function firstTimestampDate(transcriptText) {
  for (const line of transcriptText.split('\n')) {
    if (!line.includes('"timestamp"')) continue;
    try {
      const ts = JSON.parse(line).timestamp;
      const d = new Date(ts);
      if (ts && !Number.isNaN(d.getTime())) return localDate(d);
    } catch {
      // ignore malformed lines
    }
  }
  return null;
}

/**
 * Copy a transcript into logs/sessions/<YYYY-MM-DD>_<session_id>.jsonl with redaction.
 * The date is the session's start date, so a session that runs past midnight keeps one file.
 * Returns the destination path.
 */
export function saveTranscript(transcriptPath, sessionId, root = projectDir()) {
  const sessionsDir = path.join(root, 'logs', 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  const text = fs.readFileSync(transcriptPath, 'utf8');
  const dest =
    findSessionFile(sessionsDir, sessionId) ??
    path.join(sessionsDir, `${firstTimestampDate(text) ?? localDate()}_${sessionId}.jsonl`);
  const tmp = `${dest}.tmp`;
  fs.writeFileSync(tmp, redact(text, root), 'utf8');
  fs.renameSync(tmp, dest);
  return dest;
}
