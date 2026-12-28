#!/bin/sh
set -eu
: "${METRICS_TOKEN:?Missing metrics token}" "${GF_SECURITY_ADMIN_PASSWORD:?Missing Grafana credential}"
umask 077
printf '%s' "$METRICS_TOKEN" >/tmp/token
cat >/tmp/prom.yml <<'YAML'
rule_files: ["/etc/tradepulse-alerts.yml"]
scrape_configs:
  - job_name: tradepulse
    scrape_interval: 30s
    authorization:
      credentials_file: /tmp/token
    static_configs:
      - targets: ['web.railway.internal:8000']
YAML
prometheus --web.listen-address=127.0.0.1:9090 --config.file=/tmp/prom.yml --storage.tsdb.path=/tmp/metrics --storage.tsdb.retention.time=6h &
pid=$!
/run.sh &
grafana=$!
trap 'kill "$pid" "$grafana" || true' EXIT
while kill -0 "$pid" && kill -0 "$grafana"; do
  sleep 60
  promtool query instant http://127.0.0.1:9090 'up{job="tradepulse"} or ALERTS{alertstate="firing"}' || echo "collector_query_failed"
done
exit 1
