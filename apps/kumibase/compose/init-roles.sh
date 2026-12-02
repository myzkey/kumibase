#!/bin/sh
# 初回の起動時だけ実行される(公式イメージの docker-entrypoint-initdb.d)。ADR-0004
# - kumibase_admin(POSTGRES_USER)はスーパーユーザー。この初期化にだけ使い、アプリは使わない
# - kumibase_owner はテーブルの所有者(マイグレーション用)。スーパーユーザーでも BYPASSRLS でもないので、
#   FORCE ROW LEVEL SECURITY により所有者で接続しても RLS が効く
# - kumibase_app はアプリの接続。テーブルへの権限は、マイグレーションの後にアプリが付与する(grantAppRole)
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v owner_password="$KUMIBASE_DB_OWNER_PASSWORD" -v app_password="$KUMIBASE_DB_APP_PASSWORD" <<'SQL'
CREATE ROLE kumibase_owner LOGIN PASSWORD :'owner_password' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE kumibase_app LOGIN PASSWORD :'app_password' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
ALTER DATABASE kumibase OWNER TO kumibase_owner;
ALTER SCHEMA public OWNER TO kumibase_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
SQL
