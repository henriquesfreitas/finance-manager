#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
ENV_FILE="${ENV_FILE:-.env}"

cd "$PROJECT_DIR"
echo "[promotion-alerts] Launcher started at $(date --iso-8601=seconds) on $(hostname)" >&2
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Environment file not found: $PROJECT_DIR/$ENV_FILE" >&2
  exit 1
fi

# Read notification and optional provider settings so Resend/Telegram credentials
# are forwarded only to this job, not exposed to the long-running app container.
set -a
source "$ENV_FILE"
set +a

# Extra arguments are forwarded to the job. Use --stdout to print the current
# promotions summary instead of running checks or sending notifications,
# which the Telegram bot uses for /show promos.
if docker compose --env-file "$ENV_FILE" -f docker-compose.prod.yml exec -T \
  -e BACKUP_NOTIFY_EMAIL \
  -e BACKUP_FROM_EMAIL \
  -e RESEND_API_KEY \
  -e TELEGRAM_BOT_TOKEN \
  -e TELEGRAM_CHAT_ID \
  -e SERPAPI_API_KEY \
  -e SCRAPER_API_KEY \
  -e PROMO_FETCH_MODE \
  server node dist/jobs/promotion-price-alerts.js "$@"; then
  echo "[promotion-alerts] Launcher finished successfully at $(date --iso-8601=seconds)" >&2
else
  status=$?
  echo "[promotion-alerts] Launcher failed with exit code $status at $(date --iso-8601=seconds)" >&2
  exit "$status"
fi
