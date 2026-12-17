# scripts

Repository helper scripts (plain Node.js ESM, no dependencies).

| Script | npm script | Purpose |
| --- | --- | --- |
| `backfill-transcripts.mjs` | `npm run log:backfill` | Copy this project's Claude Code transcripts from `~/.claude/projects/` into `logs/sessions/` (redacted). |
| `export-prompt-dump.mjs` | `npm run log:export` | Build `docs/prompts/prompt-dump.md` from `logs/prompts/`, keeping existing annotations. |
