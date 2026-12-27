FROM node:22-bookworm-slim AS ui
WORKDIR /ui
COPY stocks-frontend/package*.json ./
RUN npm ci --no-audit
COPY stocks-frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production SERVE_WEB=true
COPY stocks-backend/package*.json ./
RUN npm ci --omit=dev --no-audit
COPY stocks-backend/ ./
COPY --from=ui /ui/dist ./web
USER node
EXPOSE 8000
CMD ["sh", "scripts/host.sh"]
