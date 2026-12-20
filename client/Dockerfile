FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY . .
RUN npm run build

FROM nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /srv
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=4s --retries=4 CMD wget -q -O /dev/null http://127.0.0.1:8080/index.html || exit 1
STOPSIGNAL SIGQUIT
ENTRYPOINT ["nginx","-g","daemon off;"]
