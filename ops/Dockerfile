FROM prom/prometheus:v3.5.0 AS metrics
FROM grafana/grafana:12.1.1
COPY --from=metrics /bin/prometheus /usr/local/bin/prometheus
COPY --from=metrics /bin/promtool /usr/local/bin/promtool
COPY ops/alerts.yml /etc/tradepulse-alerts.yml
RUN promtool check rules /etc/tradepulse-alerts.yml
COPY ops/dashboard.json /var/lib/tradepulse/dashboard.json
COPY ops/monitor.sh /monitor.sh
COPY ops/datasource.yml /etc/grafana/provisioning/datasources/tradepulse.yaml
COPY ops/provider.yml /etc/grafana/provisioning/dashboards/tradepulse.yaml
ENV GF_AUTH_ANONYMOUS_ENABLED=false GF_USERS_ALLOW_SIGN_UP=false GF_ANALYTICS_REPORTING_ENABLED=false
ENTRYPOINT ["sh","/monitor.sh"]
