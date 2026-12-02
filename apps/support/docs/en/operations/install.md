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

## SQLite container

Install Docker and generate secrets **once**, store them safely and reuse them after restarts. Do not regenerate on each restart. Key generation below also requires Node on the host.

```sh
export BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
export KUMIBASE_PERSONNEL_KEY="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"

docker build -f apps/kumibase/Dockerfile -t kumibase:local .
docker run -d --name kumibase -p 8080:8080 \
  -v kumibase:/data \
  -e BETTER_AUTH_SECRET \
  -e KUMIBASE_PERSONNEL_KEY \
  -e KUMIBASE_BASE_URL=http://localhost:8080 \
  kumibase:local
docker logs kumibase
```

Use the first-start setup token at `http://localhost:8080/setup`, then follow [Initial setup](../guide/setup.md). Production also needs HTTPS, persistent storage, email, backups and a tested restore destination. Deleting the volume loses the database; verify backups before upgrades.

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

The normal connection is separated from migrations and does not run as superuser. PostgreSQL RLS adds another protection layer.

## Workers and D1

Use `apps/kumibase/wrangler.jsonc` as the configuration source. Prepare the account/D1, bindings, URL, auth secret and personnel key. `pnpm --filter @kumibase/app deploy` builds, migrates remote D1 and deploys the Worker. It changes the actual cloud environment: operators must verify the target/backups before executing. Building the support site does not deploy the app.

Consult [D1](https://developers.cloudflare.com/d1/) and [Wrangler D1 commands](https://developers.cloudflare.com/d1/wrangler-commands/). Miniflare tests do not verify production deployment/restoration.

Next read [Configuration](./configuration.md), [Setup](../guide/setup.md) and [Backup](./backup.md), then reconcile existing formal attendance/payroll records.
