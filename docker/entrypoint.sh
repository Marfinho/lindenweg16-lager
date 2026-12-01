#!/bin/sh
# Startet den Hub: Datenverzeichnis vorbereiten, Migrationen anwenden, Next starten.
set -e

mkdir -p /data
if [ "$(id -u)" = "0" ]; then
  # Unraid: appdata gehört oft nobody:users; Hub läuft als Benutzer node
  chown -R node:node /data
  exec su-exec node "$0" "$@"
fi

echo "[entrypoint] Migrationen anwenden ($DATABASE_URL)"
node_modules/.bin/prisma migrate deploy

exec node_modules/.bin/next start -p "${PORT:-3000}"
