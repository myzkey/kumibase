---
title: Configuration, email and public URL
description: Connections, keys, email gateway, audit alerts, private R2 storage and proxy trust.
---
# Configuration, email and public URL

Application entry points/configuration are authoritative. Node and Workers have different configuration locations. Keep real secrets in protected environment/secret management, outside the repository.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Node SQLite/PostgreSQL connection; D1 uses a binding. |
| `KUMIBASE_MIGRATION_DATABASE_URL` | Separate PostgreSQL owner/migration connection. |
| `BETTER_AUTH_SECRET` | Persistent authentication secret. |
| `KUMIBASE_BASE_URL` | Actual public URL for cookies, Origin and invitation links. |
| `KUMIBASE_PERSONNEL_KEY` | 32 random bytes encoded as unpadded base64url, 43 characters. |
| `KUMIBASE_SETUP_TOKEN` | Explicit initial-registration token if supplied. |
| `KUMIBASE_TENANCY` | Deployment tenancy mode matching single/multiple-tenant design. |
| `KUMIBASE_VERSION` | Application version for operational records. |

Without the personnel key, related read/write APIs are disabled; invalid format fails startup. Preserve it separately from the database: changing it can make existing ciphertext unreadable. Existing-data key rotation is not provided.

## Email gateway

Set `KUMIBASE_MAIL_URL`, `KUMIBASE_MAIL_FROM` and optionally `KUMIBASE_MAIL_TOKEN`. Use HTTPS except localhost development HTTP. Tokens use a Bearer header, not URL credentials. The gateway accepts POST JSON:

```json
{"from":"hr@example.jp","to":"worker@example.jp","subject":"Invitation","text":"Message body"}
```

This is an HTTP adapter contract for your SMTP/provider, not a universal direct provider API. A 2xx response means accepted. The app does not blindly resend uncertain delivery, so the gateway must manage duplication/delivery too. Issued invitation links can be handed over directly; password reset needs working email. Do not log email bodies, invite/reset URLs or connection tokens.

## Audit alerts

Configure `KUMIBASE_AUDIT_ALERT_EMAIL` and email. Maintenance seals/verifies audit chains, detects unsealed backlog and suppresses duplicate alerts. Monitor logs if mail fails. These alerts concern audit integrity, not Article 36 forecasts.

When updates or maintenance seal concurrently, a conditional head update and event seals commit together. D1 uses [atomic batch commit/rollback](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch). Conflicts involving progress by another sealer reread the head and retry with increasing delays. Conflicts without head progress fail after 20 attempts by default; other database failures also remain errors. Unsealed originals remain available for subsequent maintenance and integrity checks. Do not delete audit records or manually rewind the head to suppress an error.

## Node on-premises logs

The Docker image writes JSON Lines to stdout/stderr and `/data/logs/runtime`. Compose persists `/data` in `app-data` and configures the Docker `local` logging driver for five 10MiB files. For a single container, use the logging flags in [Installation](./install.md). Docker-managed logs disappear when the container is removed; application JSONL files have a separate lifecycle. Database and reverse-proxy logs are separate from these application JSON events; manage their sensitive fields, permissions and retention in their own infrastructure.

| Environment variable | Docker default | Purpose |
| --- | --- | --- |
| `KUMIBASE_LOG_DIR` | `/data/logs/runtime` | Dedicated runtime directory; `stdout` disables file storage |
| `KUMIBASE_LOG_MAX_BYTES` | `10485760` | Maximum file size, 10MiB |
| `KUMIBASE_LOG_MAX_FILES` | `10` | Maximum retained runtime files |
| `KUMIBASE_LOG_RETENTION_DAYS` | `30` | Delete runtime files older than this age |
| `KUMIBASE_AUDIT_ARCHIVE_DIR` | `/data/log-archive` | Dedicated audit archive/checkpoint directory; `off` disables it |
| `KUMIBASE_SETUP_TOKEN_FILE` | `/data/setup-token` | Private automatically generated bootstrap credential |

For direct Node startup, an unset runtime directory means stdout-only and an unset archive directory disables archiving. File destinations must be absolute. Use **one application process per directory**, with distinct destinations for replicas. Shared multi-process destinations are unsupported. New directories/files use modes 700/600. Symlink destinations and existing directories accessible to other users are rejected; prepare a dedicated directory owned by the application user.

### Correlation and error diagnosis

Each HTTP response has a server-generated `X-Request-ID`, also recorded as `executionId`. Incoming request IDs are not trusted. Problem Details `instance` becomes the error's `correlationId`. Business audit records use the same HTTP ID in `auditRequestId`. Background events carry `parentExecutionId`; background and minutely maintenance record completion and failure.

Records include UTC start/end, duration, allowlisted method, canonical route classification, status, known Problem code and outcome. They exclude full URLs, queries, bodies, cookies, authorization, names, email addresses and employee/tenant IDs. Exceptions retain only permitted kinds/codes, approved source basenames/line numbers and `errorFingerprint`. Messages, SQL, absolute paths and raw stacks are omitted. Match the fingerprint/location against the same build's bundle. Authentication-library diagnostics also discard message text.

```sh
docker logs kumibase
docker exec kumibase ls /data/logs/runtime
docker compose -f apps/kumibase/compose.yaml logs app
docker compose -f apps/kumibase/compose.yaml exec app ls /data/logs/runtime
```

### Retention and failures

Runtime files are named `runtime-<UTC date>-<creation time>-<UUID>.jsonl`. They roll at UTC midnight or the size limit. Startup, rotation and maintenance prune files by age, count and total capacity. The first reached limit removes oldest files, so this does not guarantee 30 days of history. Business audit originals and audit archives are excluded from runtime pruning.

Each record is at most 4,096 bytes and the file-write queue is bounded at 1,024 records. Filesystem failure, disk exhaustion or queue overflow emits `runtime_log_write_failed` to stderr without changing the business response. Monitor this and `runtime_log_cleanup_failed`: they indicate missing durable logs and require storage/collector recovery. Monitor stdout and files; deployment-platform monitoring must cover Node startup failures or periods when the container is down.

SIGTERM/SIGINT stop new connections and periodic work and drain pending tasks/log writes, with a ten-second deadline. Compose allows fifteen seconds before forced termination. SIGKILL, power loss and hard timeouts can lose unfinished records.

### Local audit archives

Existing minutely maintenance copies at most 100 sealed events per tenant into v1 JSONL under `audit/v1/`, with durable cursors under `audit-checkpoints/v1/`. Hashes, sequence continuity and the database's sealed tail are verified on resume. Batches are immutable to the writer; checkpoints are atomically replaced. A restored database behind the checkpoint or tampered stored bytes fails without rewinding history.

This is separate file storage, not automatic off-host/S3 transfer or a replacement for database backups. Operators configure archive backup, permissions and retention separately; see [Backup](./backup.md).

Bootstrap tokens are never runtime-log entries. Read `/data/setup-token` with `docker exec kumibase cat /data/setup-token`, or supply `KUMIBASE_SETUP_TOKEN`. Unfinished setup reuses the generated private file after restart. Do not copy it into shared logging or screenshots.

## Workers R2 storage

Connect a private R2 bucket through the `LOGS` binding to store audit archives and HTTP/scheduled execution summaries. It is a binding, not a string environment variable/public URL. Configure your bucket in `apps/kumibase/wrangler.jsonc`:

```jsonc
"r2_buckets": [
  { "binding": "LOGS", "bucket_name": "kumibase-private-logs" }
]
```

See the [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/). Disable both `r2.dev` access and public custom domains; neither is needed for binding writes. These [public access settings](https://developers.cloudflare.com/r2/buckets/public-buckets/) are independent.

| Prefix | Content |
| --- | --- |
| `audit/v1/` | Sealed audit JSON Lines, including tenant, sequences and chain hashes. |
| `audit-checkpoints/v1/` | Mutable progress JSON for retrying archive delivery. |
| `runtime/v1/` | One JSON per HTTP/scheduled execution. |

Audit archives include identifiers/business information: restrict readership. D1 remains the original/search/verification store. R2 does not replace database/key backups. See [Retention and Bucket Lock](./backup.md#retention-and-bucket-lock).

Runtime summaries contain execution/correlation IDs, start/end, duration and outcome. HTTP adds allowlisted method, fixed route classification, status and a recognised Problem code when available. They omit raw console output, exception messages/stacks, full URLs/queries, headers/bodies, names/emails and user/employee/tenant IDs. They are not full Workers Logs copies.

Coverage is executions reaching Worker `fetch`/`scheduled` and successfully writing completion. Direct static asset responses, startup failures, CPU limits and forced termination may be absent. Use Cloudflare monitoring too. The existing single minutely Cron shares audit sealing/verification/archive delivery and records its outcome. No additional Cron is needed. Without `LOGS`, R2 writes are skipped while DB audit/Workers Logs continue; monitor R2 write failures there.

As reviewed December 2, 2026, [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) list five Cron triggers/account and 10 ms CPU/execution for Free. One Cron still has separate CPU/D1/R2 usage limits. Production free-tier suitability is unmeasured: monitor time/backlog before choosing a plan. The 100-record archive batch cap is not a cap on all Cron work: existing sealing handles unsealed backlog and verification the sealed history. Large production histories may need batching/runtime changes after measurement.

## Proxy trust and client IP

Node defaults to socket peer IP, ignoring arbitrary `X-Forwarded-For`. Only behind a controlled proxy, set `KUMIBASE_TRUST_PROXY=1` with e.g. `KUMIBASE_IP_HEADER=x-forwarded-for`. The proxy must replace external headers and block direct app access. Header configuration alone fails startup. Workers uses Cloudflare-provided client information.

Keep public URL, secrets, key and database consistent across restarts/restores. Limit setup/invitation credentials to intended recipients. See [Permissions](../guide/permissions.md) and [Restoration](./backup.md).

## Webhook delivery configuration

Set `KUMIBASE_WEBHOOK_HOSTS` to a comma-separated list of exact trusted receiver hostnames, for example `hooks.example.jp,events.partner.example`. Only permit hosts whose DNS and receiver administration you trust. Do not allow user-controlled hosting domains or wildcards. An empty setting disables registration and delivery.

Webhook signing secrets are encrypted using the existing persistent `KUMIBASE_PERSONNEL_KEY` with a purpose-specific context. API tokens work without this encryption key, but webhooks do not. Changing the persistent key also affects decryption of existing webhook secrets; manage it with your backups.

On Node, use the environment variable or the equivalent Compose setting. Node delivery checks all DNS answers, rejects private/reserved addresses and pins the connection to a validated address. On Workers, configure the same variable in Wrangler `vars`; delivery uses Cloudflare outbound fetch and the host allowlist. This does not implement Node's DNS pinning, so allow only operator-controlled or trusted public hosts. Do not add VPC/private-service proxies as generic delivery paths.

Only HTTPS is supported, redirects are not followed and response bodies are discarded. Do not log keys, signatures or payloads. API tokens and signing secrets are shown only once in settings. See the [management screen and receiver verification](../developers/index.mdx#external-api-and-webhooks).

Integration storage requires schema 15, `0015-external-integrations.sql`. Node applies migrations during normal startup. For production Workers, the existing deployment script includes `wrangler d1 migrations apply DB --remote`; use `wrangler d1 migrations apply DB --local` for the ordinary local D1 profile. For the isolated local Seeder database, stop its server and rerun `pnpm seed:local`. Back up the target database and verify the connection/profile before applying migrations.
