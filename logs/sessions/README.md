# logs/sessions

Full Claude Code session transcripts, `YYYY-MM-DD_<session_id>.jsonl` (date = day the session started).

Written automatically by the `Stop` and `SessionEnd` hooks (`.claude/hooks/save-transcript.mjs`), which overwrite the file with the latest state of the session. Sessions from before the hooks existed can be copied in with `npm run log:backfill`. Secrets are redacted before writing.
