// Stop + SessionEnd hook: copy the session transcript to logs/sessions/<YYYY-MM-DD>_<session_id>.jsonl
// (redacted, overwritten each time so it always holds the latest state). Always exits 0.
import { readStdin, saveTranscript } from './lib/logging.mjs';

try {
  const input = JSON.parse((await readStdin()) || '{}');
  if (input.transcript_path && input.session_id) {
    saveTranscript(input.transcript_path, input.session_id);
  }
} catch {
  // logging must never interfere with the session
}
process.exit(0);
