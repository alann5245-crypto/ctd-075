# Cloud Workflow Orchestrator (`ctd-075`)

A lightweight, stateless GitHub Actions runner and Cloudflare Worker Edge Gateway designed for exact-time scheduled cloud state synchronization, multi-channel webhook dispatch routing, and automated health checks.

## Architecture Overview

- **Exact-Time Edge Scheduling:** Cloudflare Worker Cron Triggers dispatch `scheduled_routine` events at exact sub-second intervals, backed by wall-clock-aware GitHub Actions schedules.
- **Stateless Execution:** Runtime dependencies and search indexes are resolved ephemeral-first using [`uv`](https://github.com/astral-sh/uv) and deterministic Git-tree-keyed caching.
- **Zero-Leak Isolation:** Credentials are injected exclusively via transient HTTP headers during checkout/sync and never written to workspace `.git/config` or child tool environments.
- **Concurrency Control:** Serialized execution queues guarantee atomic state transitions while keeping interactive webhook responses decoupled from background routines.

## Workflow Triggers

| Trigger | Schedule / Event | Description |
| :--- | :--- | :--- |
| `repository_dispatch` | `scheduled_routine` | Exact-second Cloudflare Worker Cron Triggers (`23:15`, `05:30`, `13:45` UTC) |
| `repository_dispatch` | `telegram_webhook` | Multi-bot webhook event ingestion (`MAIN_BOT`, `BOT_1`, `BOT_2`, `BOT_3`) |
| `schedule` | `23:15`, `05:30`, `13:45` UTC | Fallback automated tri-daily synchronization cycles |
| `workflow_dispatch` | Manual Input | On-demand execution (`prompt`, `bot`, `slot`) |
| `issue_comment` | `created` | Interactive repository event hooks |

## License

MIT License

Last active: 2026-11