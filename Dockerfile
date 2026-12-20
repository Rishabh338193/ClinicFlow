FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

FROM base AS web
COPY client/package*.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY client/ ./
RUN VITE_PORTFOLIO=1 npm run build

FROM base AS packages
COPY server/package*.json ./

FROM packages AS generate
RUN npm ci --no-fund --no-audit
COPY server/prisma.config.ts ./
COPY server/prisma/schema.prisma ./prisma/
RUN DATABASE_URL=postgresql://localhost/build ./node_modules/.bin/prisma generate

FROM packages AS modules
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit

FROM packages AS runtime
COPY --from=modules /app/node_modules ./node_modules
COPY server/src ./src
COPY --from=generate /app/src/generated ./src/generated
COPY --from=web /app/dist ./public
ENV NODE_ENV=production CLINICFLOW_PORTFOLIO=1
USER node
EXPOSE 10000
HEALTHCHECK --interval=60s --timeout=5s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","--env-file-if-exists=/etc/secrets/clinicflow.env","--dns-result-order=ipv4first","--no-network-family-autoselection","src/server.js"]
