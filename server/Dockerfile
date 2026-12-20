FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./

FROM base AS dependencies
RUN npm ci --no-fund --no-audit
COPY prisma.config.ts ./
COPY prisma ./prisma
RUN DATABASE_URL=postgresql://localhost/build ./node_modules/.bin/prisma generate

FROM dependencies AS migration
COPY grant.mjs ./
USER node
CMD ["node","node_modules/prisma/build/index.js","migrate","deploy"]

FROM base AS modules
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit

FROM base AS runtime
ENV NODE_ENV=production PORT=5001
COPY --from=modules /app/node_modules ./node_modules
COPY src ./src
COPY --from=dependencies /app/src/generated ./src/generated
USER node
EXPOSE 5001
HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=4 CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/api/health',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
STOPSIGNAL SIGTERM
CMD ["node","src/server.js"]
