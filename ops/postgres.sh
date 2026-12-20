#!/bin/sh
set -eu
export APP_KEY="$(cat /run/secrets/sql_app)"
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v ON_ERROR_STOP=1 <<'SQL'
\getenv key APP_KEY
CREATE ROLE cf_app LOGIN PASSWORD :'key';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO cf_app;
SQL
