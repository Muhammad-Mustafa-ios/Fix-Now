FROM node:22-bookworm-slim

WORKDIR /app

# Install g++ for the C++17 FixNow DSA matching engine
RUN apt-get update \
  && apt-get install -y --no-install-recommends g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* bun.lock* ./
RUN npm install --no-audit --no-fund

COPY . .

# Vite embeds VITE_* env vars at build time if passed as build-args
ARG VITE_APPWRITE_ENDPOINT=https://cloud.appwrite.io/v1
ARG VITE_APPWRITE_PROJECT_ID=
ARG VITE_APPWRITE_DATABASE_ID=fixnow_database
ARG VITE_APPWRITE_AVATARS_BUCKET_ID=fixnow_avatars
ARG VITE_APPWRITE_ATTACHMENTS_BUCKET_ID=fixnow_attachments
ARG VITE_APPWRITE_FUNCTION_ID=fixnow-operations
ARG VITE_GOOGLE_MAPS_API_KEY=
ARG VITE_OSM_TILE_URL=https://tile.openstreetmap.org/{z}/{x}/{y}.png

ENV NODE_ENV=production
ENV PORT=3000

RUN npm run build

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
