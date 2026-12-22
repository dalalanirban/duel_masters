# syntax=docker/dockerfile:1
#
# Builds the Node.js PvP + Profile backend as a self-contained bundle using
# node:22-slim. Reuses web/src/engine and web/src/data/all_cards.json at build
# time so the runtime image needs only Node + pg + server/dist/server.mjs.

# ---- Build stage ----
FROM node:22-slim AS build
WORKDIR /workspace

# Install server build dependencies
COPY server/package.json server/package-lock.json* ./server/
RUN cd server && npm install --no-audit --no-fund

# Copy server source and shared pure-TS engine + card dataset
COPY server/ ./server/
COPY packages/domain/engine/ ./packages/domain/engine/
COPY packages/domain/types/ ./packages/domain/types/
COPY packages/domain/deckStorage.ts ./packages/domain/deckStorage.ts
COPY packages/domain/data/cardCatalogCore.ts ./packages/domain/data/cardCatalogCore.ts
COPY packages/domain/data/presetRecipes.ts ./packages/domain/data/presetRecipes.ts
COPY packages/domain/data/all_cards.json ./packages/domain/data/all_cards.json
COPY packages/domain/data/sets.json ./packages/domain/data/sets.json

RUN npm --prefix server run build

# ---- Runtime stage ----
FROM node:22-slim AS runtime
WORKDIR /app/server
ENV NODE_ENV=production
ENV SERVER_PORT=10000
EXPOSE 10000

COPY server/package.json server/package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=build /workspace/server/dist ./dist

CMD ["node", "dist/server.mjs"]
