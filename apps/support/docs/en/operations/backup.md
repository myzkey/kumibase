---
title: Backup, upgrades and migration
description: Native/portable backups, D1 retention, R2 archive retries and restoration checks.
---
# Backup, upgrades and migration

Backups include employee/authentication information. Retain the database, personnel key, auth secret, app version and operational configuration with appropriate separate protection.

## Node maintenance

From the root, set `DATABASE_URL` through protected configuration, without embedding real secrets in commands:

```sh
pnpm --filter @kumibase/app maintenance backup /safe/backup.sqlite
pnpm --filter @kumibase/app maintenance doctor
pnpm --filter @kumibase/app maintenance audit-verify
```

After building, use `node apps/kumibase/dist/node/maintenance.mjs ...`; inside the container's `/app`, use `node dist/node/maintenance.mjs ...`.

## SQLite

The online backup API creates a consistent copy without overwriting an existing output. Copying only a live database file can mismatch its WAL; see [SQLite backup documentation](https://www.sqlite.org/backup.html).

Stop the server and point `DATABASE_URL` to a **different, non-existent database path** before restoring:

```sh
pnpm --filter @kumibase/app maintenance restore /safe/backup.sqlite
pnpm --filter @kumibase/app maintenance doctor
pnpm --filter @kumibase/app maintenance audit-verify
```

Startup migrations also create a pre-migration copy, which does not replace periodic off-host backups.

## PostgreSQL

Provide compatible `pg_dump`/`pg_restore` and an administrative connection that avoids RLS row omissions. `KUMIBASE_PG_BIN` can specify tool location; the small app image need not bundle them.

```sh
pnpm --filter @kumibase/app maintenance backup /safe/kumibase.dump
```

Native restore requires an empty database, uses one transaction and stops on errors. Check owner/app roles, RLS, audit and decryption. Cluster roles/PITR are separate infrastructure responsibilities. See [pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html).

## Portable SQLite/PostgreSQL migration

Use an empty destination with the same schema version:

```sh
# Set DATABASE_URL to the source.
pnpm --filter @kumibase/app maintenance export /safe/kumibase-portable.tar
# Change DATABASE_URL to the empty destination.
pnpm --filter @kumibase/app maintenance import /safe/kumibase-portable.tar
```

| Area | Behaviour |
| --- | --- |
| Business data | Keeps IDs, encrypted personal data, punches, closed snapshots, audit and future-setting originals/amendments. |
| Validation | Schema, tenant, columns, counts, SHA-256, audit and closed snapshots. |
| Personnel key | Same separately supplied key required; missing/mismatched keys reject import. |
| Authentication | User records remain; password hashes, sessions, TOTP and similar secrets are excluded. |
| After migration | Configure email before exposure, reset passwords and re-enrol MFA. |
| Limits | 256 MiB archive, 4 MiB row, 1 MiB manifest; no old-schema auto-conversion or portable credentials. |

The archive itself is unencrypted; protect storage/transport. Hashes detect corruption, not signed authenticity if an attacker changes both data and manifest. Native backups for the same DB product include different authentication guarantees.

## D1

Use [official D1 export commands](https://developers.cloudflare.com/d1/wrangler-commands/) and encrypt/version backups in separately managed storage. [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) alone is not statutory long-term retention. The Node portable CLI does not directly connect to remote D1. Rehearse restoration in a test DB with matching Worker/schema versions.

## Node runtime files and audit archives

Docker persists runtime JSONL under `/data/logs/runtime` and audit batches/checkpoints under `/data/log-archive`. Preserve and back up Compose's `app-data` separately from PostgreSQL's `db` volume. The SQLite container keeps both under its persistent `/data` volume. Stop the app and let writes drain before file copying, or use a consistent storage snapshot rather than copying partially written files.

Keep audit batches and `audit-checkpoints/v1/` from the same point in time. Restoring an older database can put the checkpoint ahead; archiving then stops. Reconcile the database's sealed tail, cursor and stored JSONL. Do not delete or rewind just the checkpoint to suppress failures. Filesystem permissions restrict access but do not provide administrator-proof WORM storage.

Automatic runtime pruning excludes audit archives, database originals, encryption keys and the private generated bootstrap credential. Define their retention separately and protect/encrypt backups. Off-host/S3 transfer requires your own backup or log collection infrastructure. See [Node log configuration](./configuration.md#node-on-premises-logs).

## R2 audit archives and runtime logs

`LOGS` uses a [private bucket](./configuration.md#workers-r2-storage). Audit archives copy sealed events; D1 retains originals/search/verification. R2 alone cannot restore the business database. Continue separate D1/key/secret/version/config backups.

| Purpose | Object key |
| --- | --- |
| Audit | `audit/v1/<tenant UUID>/<20-digit first>-<20-digit last>-<last chain hash>.jsonl` |
| Progress | `audit-checkpoints/v1/<tenant UUID>.json` |
| Runtime | `runtime/v1/<UTC year>/<month>/<day>/<http or scheduled>/<execution UUID>.json` |

Each existing Cron sends at most 100 sealed events per tenant. The first JSONL line contains format/version, tenant, sequence range, chain hashes, count and record-content SHA-256. Unsealed records are not sent. Batches over 4 MiB stop without discarding records; monitor failures/backlog.

Archives are create-only. Existing keys are reused only after size/hash/content verification; mismatches stop without overwriting. Failure leaves progress unchanged for retry from D1 next Cron. Checkpoints include last sequence/hash/key and use ETag conditional updates to detect conflicts. If only checkpoint update fails, the next attempt verifies/reuses the archive. Invalid checkpoints are not silently treated as initial state.

After restoring older D1, R2 progress may be ahead or its chain differ: archiving stops. Rehearsals must reconcile sealed D1 tails with R2 checkpoints/archives; do not hide problems by casually deleting/rewriting progress.

Runtime records are at most 4,096 bytes, with UTC start/end and a key date from execution start. Only defined outcomes/correlation information are saved. Failed writes produce `runtime_log_write_failed` and execution ID in Workers Logs. HTTP writes use `ctx.waitUntil()`, without a durable delivery queue/automatic retry; timeout/termination can lose records. This differs from audit retries. See [waitUntil](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil).

### Retention and Bucket Lock

Restrict [Bucket Lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/) to **`audit/`**. Never lock mutable `audit-checkpoints/` or the whole bucket without a prefix. Locks do not absolutely prevent administrators from changing configuration; manage privileges/history.

Choose `runtime/` retention and [Lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) by investigation needs, privacy and costs, separately from statutory registers. Explicitly scope automatic deletion to avoid deleting audit/checkpoints. Set an audit retention policy distinct from statutory-record retention and account for locks taking precedence over lifecycle deletion.

## Restore and upgrade checks

Before switching connections, verify employee counts, recent originals, closing sequences, registers, decryption, audit chains and identical-version payroll hashes. Recheck pending seals after normal startup. Upgrade in order: version check, backup, matching app/migration, doctor/audit/business verification. Older code rejects a newer database. Retain originals/backups through verification.

Local SQLite/PostgreSQL restore/round trips and D1 contracts are tested; production D1, your email/payroll and restoration rehearsal still require environment-specific verification. See [Retention law](../legal/records.md).
