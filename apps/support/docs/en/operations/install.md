---
title: Self-hosting
description: Source-based installation with Node/SQLite, PostgreSQL Compose or Workers/D1.
---
# Self-hosting

The application and this support site are distributed separately. Run commands from the repository root.

| Deployment | Characteristics | Prepare |
| --- | --- | --- |
| Node + SQLite | Single container/persistent volume | Database/keys, online backups and restore destination. |
| Node + PostgreSQL | App and database, e.g. Compose | Owner/app roles, administrative backup connection and DB operations. |
| Workers + D1 | Worker and D1 | Account, database, bindings, secrets, migrations and cloud restoration checks. |

Kumibase is in development. These instructions build source rather than assume a finished public registry image or one-click installer.

## Local sample environment

Install Node.js 26.14.0 (26.x) and pnpm, then run from the repository root. No Cloudflare account login is needed.

```sh
pnpm install
pnpm seed:local
pnpm dev:seed
```

Open the [sample login page](http://127.0.0.1:18793/login). All three accounts use the password `kumibase-local-demo-123456`.

| Role | Email | Example tasks |
| --- | --- | --- |
| Administrator | `admin@kumibase.test` | Employee/settings administration and independent request approval |
| Employee | `employee@kumibase.test` | Own punches, attendance and correction requests |
| HR | `hr@kumibase.test` | Attendance, leave and period review |

The seeder creates a fictional company, workplace, department, two employees, a fixed 09:00–18:00 schedule, employment/attendance assignments, work rules, a holiday calendar and a sample scope confirmation. Hire dates and initial settings start on `2026-01-01`. It does not create leave grants, historical punches, approvals or closings. Use the employee account to try punching; the administrator is not linked to an employee.

Data persists in `apps/kumibase/.wrangler/local-seed`, separately from the D1 used by ordinary `pnpm --filter @kumibase/app dev`. Use `pnpm dev:seed` for sample data and ordinary dev for your existing development data. Stop the sample server before running the seeder again.

Reruns reuse existing samples and preserve employee names and saved employment/assignment history. Partial runs fill missing settings, with invitation acceptance progress saved locally. An unrelated company or changed login credentials stop the operation. A manually revoked scope confirmation is not automatically reinstated.

This loopback-only development profile uses public dummy credentials; do not use it for production or real employee data. Configuration is in `apps/kumibase/scripts/local-seed/wrangler.jsonc`; the entry point is `apps/kumibase/scripts/seed-local.ts`. Migrations always use `--local`, remote bindings are disabled, and the state directory is ignored by Git.

## SQLite container

Install Docker and generate secrets **once**, store them safely and reuse them after restarts. Do not regenerate on each restart. Key generation below also requires Node on the host.

```sh
export BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
export KUMIBASE_PERSONNEL_KEY="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"

docker build -f apps/kumibase/Dockerfile -t kumibase:local .
docker run -d --name kumibase -p 8080:8080 --stop-timeout 15 \
  --log-driver local --log-opt max-size=10m --log-opt max-file=5 \
  -v kumibase:/data \
  -e BETTER_AUTH_SECRET \
  -e KUMIBASE_PERSONNEL_KEY \
  -e KUMIBASE_BASE_URL=http://localhost:8080 \
  kumibase:local
docker logs kumibase
docker exec kumibase cat /data/setup-token
```

Read the automatically generated token from the private `/data/setup-token` file and use it at `http://localhost:8080/setup`, then follow [Initial setup](../guide/setup.md). Production also needs HTTPS, persistent storage, email, backups and a tested restore destination. Deleting the volume loses the database; verify backups before upgrades.

## PostgreSQL Compose

The source of truth is `apps/kumibase/compose.yaml`. Supply `KUMIBASE_DB_ADMIN_PASSWORD` for initialization, `KUMIBASE_DB_OWNER_PASSWORD` for ownership/migrations, `KUMIBASE_DB_APP_PASSWORD` for the app, `BETTER_AUTH_SECRET`, any personnel key and the public URL through protected configuration. URL-encode connection passwords where necessary; do not record real credentials in source/command arguments.

The standard Compose references a distribution image. For local source builds, build `kumibase:local` above and save a root `compose.local.yaml`:

```yaml
services:
  app:
    image: kumibase:local
```

```sh
docker compose -f apps/kumibase/compose.yaml -f compose.local.yaml up -d
docker compose -f apps/kumibase/compose.yaml -f compose.local.yaml logs app
```

For Compose, retrieve the generated credential with `docker compose -f apps/kumibase/compose.yaml -f compose.local.yaml exec app cat /data/setup-token`. Keep both volumes: `app-data` holds runtime logs, audit archives and the generated token; `db` holds PostgreSQL originals.

The normal connection is separated from migrations and does not run as superuser. PostgreSQL RLS adds another protection layer.

## Workers and D1

Use `apps/kumibase/wrangler.jsonc` as the configuration source. Prepare the account/D1, bindings, URL, auth secret and personnel key. `pnpm --filter @kumibase/app deploy` builds, migrates remote D1 and deploys the Worker. It changes the actual cloud environment: operators must verify the target/backups before executing. Building the support site does not deploy the app.

Consult [D1](https://developers.cloudflare.com/d1/) and [Wrangler D1 commands](https://developers.cloudflare.com/d1/wrangler-commands/). Miniflare tests do not verify production deployment/restoration.

Next read [Configuration](./configuration.md), [Setup](../guide/setup.md) and [Backup](./backup.md), then reconcile existing formal attendance/payroll records.

Versions with flex forecasts require database schema 17. Stop the local app, then run `pnpm --filter @kumibase/app exec wrangler d1 migrations apply DB --local`; use `pnpm seed:local` for the sample D1. Existing fixed-hour records and unreviewed legacy flex settings are preserved.


This release uses scope-confirmation version 2. After upgrading, an administrator must review the workplace scope in Settings, including individual restrictions. An old confirmation is not treated as consent to the expanded scope.
