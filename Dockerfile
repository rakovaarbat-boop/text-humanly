# syntax=docker/dockerfile:1
#
# Образ для Yandex Cloud: сборка фронтенда + запуск Node-сервера.
# Сервер использует только встроенные модули Node (node:sqlite, node:https),
# поэтому в рантайме внешние зависимости не нужны.

# ---------- Сборка фронтенда ----------
FROM node:24-bookworm-slim AS build

WORKDIR /app

# ВМ на 2 ГиБ RAM: ограничиваем кучу Node, чтобы npm ci и vite build
# не были убиты OOM-killer'ом. Значение ниже объёма RAM — остальное
# закрывает swap.
ENV NODE_OPTIONS=--max-old-space-size=1536

COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund

COPY vite.config.js ./
COPY client ./client
RUN npm run build

# ---------- Рантайм ----------
FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data

WORKDIR /app

# ca-certificates нужны для HTTPS-запросов к GigaChat, Text.ru и Wordstat.
# sqlite3 — для консистентных бэкапов базы (deploy/backup.sh).
# /data — точка монтирования постоянного тома с базой SQLite.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates sqlite3 \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data \
    && chown -R node:node /data

COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server
COPY --from=build --chown=node:node /app/server/public ./server/public

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
