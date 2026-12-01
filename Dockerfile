# Builds the dashboard once and runs the API or the mock target from the same image.
# The workspace runs TypeScript directly through tsx, so the runtime keeps node_modules.
FROM node:24-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.23.0
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app \
 && mkdir -p /app/runs && chown app:app /app/runs
COPY --from=build --chown=app:app /app /app
USER app
EXPOSE 8790 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- "http://127.0.0.1:${API_PORT:-8790}/health" >/dev/null || exit 1
CMD ["node", "--import", "tsx", "apps/api/src/server.ts"]
