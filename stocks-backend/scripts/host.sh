#!/bin/sh
set -eu
: "${DATABASE_URL:?Missing PostgreSQL connection}"
: "${REDIS_URL:?Missing Redis connection}"
node scripts/migrate.js
case "${SERVICE_ROLE:-web}" in
 worker) exec node workers/matchingWorker.js ;;
 web)
   if [ "${SEED_DEMO:-false}" = true ]; then
     : "${DEMO_PASSWORD:?Set the demo account password}"
     node scripts/seed.js
   fi
   exec node server.js ;;
 *) echo 'Unknown SERVICE_ROLE' >&2; exit 1 ;;
esac
