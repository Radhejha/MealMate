# syntax=docker/dockerfile:1
# Web app image: production build served by nginx, /api proxied to the gateway.
# Build from the repository root (the web app needs packages/contracts):
#   docker build -f apps/web/Dockerfile -t mealmate-web .
# Usually started via docker compose (see docker-compose.yml).

# ---- build: install deps, compile contracts, build the static bundle ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
# every workspace's package.json, so npm ci matches the lockfile
COPY packages/contracts/package.json packages/contracts/
COPY packages/service-kit/package.json packages/service-kit/
COPY services/gateway/package.json services/gateway/
COPY services/food-service/package.json services/food-service/
COPY services/recipe-service/package.json services/recipe-service/
COPY services/ai-service/package.json services/ai-service/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY packages/contracts packages/contracts
COPY apps/web apps/web
RUN npm run build -w @mealmate/contracts \
 && npm run build -w @mealmate/web

# ---- runtime: nginx with the static files only ----
FROM nginx:1.29-alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
