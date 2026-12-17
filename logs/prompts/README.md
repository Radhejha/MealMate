# logs/prompts

Raw prompt log, written automatically by the `UserPromptSubmit` hook (`.claude/hooks/log-prompt.mjs`).

One file per local day, `YYYY-MM-DD.jsonl`, one JSON object per line:

```json
{"timestamp":"2026-12-17T23:40:03.439+01:00","session_id":"...","prompt":"...","git_branch":"main","git_commit":"abc1234"}
```

Secrets are redacted before writing. Do not edit by hand; annotate prompts in `docs/prompts/prompt-dump.md` instead.
