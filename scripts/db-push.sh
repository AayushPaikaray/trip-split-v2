#!/usr/bin/env bash
# Applies supabase/migrations/*.sql, in order, to the database in SUPABASE_DB_URL
# (read from .env.local). Run once on a fresh Supabase project.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
[ -f .env.local ] && set -a && . ./.env.local && set +a
: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL in .env.local (Supabase → Connect → connection string)}"
for f in supabase/migrations/*.sql; do
  echo "→ $f"
  podman run --rm -i docker.io/library/postgres:17 \
    psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -q -f - < "$f"
done
echo "Done."
