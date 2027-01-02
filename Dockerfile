FROM node:24-bookworm-slim AS build
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --include=dev

WORKDIR /app/extension
COPY extension/package.json extension/package-lock.json ./
RUN npm ci --include=dev

WORKDIR /app/backend
COPY backend/ ./
RUN npm run build

WORKDIR /app/extension
COPY extension/ ./
RUN npm run build

FROM node:24-bookworm-slim AS dependencies
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    frontendPath=/app/extension
WORKDIR /app/backend
COPY --from=dependencies /app/backend/package.json ./
COPY --from=dependencies /app/backend/node_modules ./node_modules
COPY --from=build /app/build/backend/ ./
COPY --from=build /app/build/extension/ /app/extension/
USER node
EXPOSE 3000
CMD ["node", "index.js"]
