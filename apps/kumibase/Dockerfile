# 単一コンテナ(SQLite)と Docker Compose(PostgreSQL)で使うイメージ(ADR-0007・0015)
# ビルド: docker build -f apps/kumibase/Dockerfile -t kumibase .   (リポジトリの最上位で実行する)

FROM node:26.14.0-slim AS build
WORKDIR /src
# better-sqlite3 にビルド済みのバイナリが無い環境では、ソースからビルドする。そのための道具はこの段にだけ入れる
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.5.1
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @kumibase/app build
# バンドルに含めなかったネイティブのドライバだけを、実行用の node_modules に入れる
RUN mkdir /runtime && cd /runtime \
  && node -e "const p=require('/src/apps/kumibase/package.json').dependencies; require('fs').writeFileSync('package.json', JSON.stringify({private:true,dependencies:{'better-sqlite3':p['better-sqlite3'],pg:p.pg}}))" \
  && npm install --omit=dev --no-audit --no-fund

FROM node:26.14.0-slim
ENV NODE_ENV=production \
    DATABASE_URL=file:/data/kumibase.db \
    PORT=8080 \
    KUMIBASE_LOG_DIR=/data/logs/runtime \
    KUMIBASE_AUDIT_ARCHIVE_DIR=/data/log-archive \
    KUMIBASE_SETUP_TOKEN_FILE=/data/setup-token
WORKDIR /app
COPY --from=build /runtime/node_modules ./node_modules
COPY --from=build /src/apps/kumibase/dist ./dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
CMD ["node", "dist/node/server.mjs"]
