# syntax=docker/dockerfile:1
# ai-service image. Build from the repository root (the service needs the shared packages):
#   docker build -f services/ai-service/Dockerfile -t mealmate-ai-service .
# Usually started via docker compose (see docker-compose.yml).

# ---- build: install all deps, compile contracts, service-kit and the service ----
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
COPY packages/service-kit packages/service-kit
COPY services/ai-service services/ai-service
RUN npm run build -w @mealmate/contracts \
 && npm run build -w @mealmate/service-kit \
 && npm run build -w @mealmate/ai-service

# ---- runtime: production deps and compiled JavaScript only ----
FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/service-kit/package.json packages/service-kit/
COPY services/gateway/package.json services/gateway/
COPY services/food-service/package.json services/food-service/
COPY services/recipe-service/package.json services/recipe-service/
COPY services/ai-service/package.json services/ai-service/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/packages/service-kit/dist packages/service-kit/dist
COPY --from=build /app/services/ai-service/dist services/ai-service/dist
# the versioned prompt files are read at runtime (prompts/pick-v1.md)
COPY services/ai-service/prompts services/ai-service/prompts
USER node
EXPOSE 4003
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4003/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "services/ai-service/dist/server.js"]
