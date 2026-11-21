# Orca 1.4.265 signal fixtures

The three `escalation-*.json` files are unmodified message records from `orca orchestration inbox --limit 10000 --json --full` on 2026-11-21. Their IDs are `msg_chaterr_380580ac2a0f6bb82165a096`, `msg_stop_764680c176249720f867ff13`, and `msg_stop_fc8a3ae86b5a0c601faf22cc`. Inbox returns payload as a JSON string; Run check can return it as an object. `worker-show-full.json` is the existing captured 1.4.265 worker-show --full fixture.
