#!/usr/bin/env bash
# Docker 없이 로컬에서 '작은 Supabase'(Postgres + Auth + PostgREST + 메일 수신기)를 띄운다.
# 끝-끝 테스트와 화면 확인용. 실제 운영 Supabase 와는 관계없다.
# 필요: PostgreSQL 16 (initdb/pg_ctl), node 20+, python3 + aiosmtpd(pip), curl
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/scripts/local-stack"
STACK="${STACK_DIR:-/tmp/mes-stack}"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
PGPORT=54329
AUTH_VER=v2.180.0
PGRST_VER=v12.2.3
SECRET="local-dev-jwt-secret-at-least-32-characters-long"
mkdir -p "$STACK"/{bin,mail,shots,pg}
export STACK_DIR="$STACK"

# 1) 바이너리 받기 (처음 한 번)
if [ ! -x "$STACK/bin/auth" ]; then
  curl -sSL "https://github.com/supabase/auth/releases/download/$AUTH_VER/auth-$AUTH_VER-x86.tar.gz" | tar -xz -C "$STACK/bin"
fi
if [ ! -x "$STACK/bin/postgrest" ]; then
  curl -sSL "https://github.com/PostgREST/postgrest/releases/download/$PGRST_VER/postgrest-$PGRST_VER-linux-static-x64.tar.xz" | tar -xJ -C "$STACK/bin"
fi

# 2) Postgres (root 로 실행 중이면 postgres 사용자로)
RUNPG=""; [ "$(id -u)" = "0" ] && { chown -R postgres "$STACK/pg"; RUNPG="su postgres -c"; }
pgdo() { if [ -n "$RUNPG" ]; then $RUNPG "$*"; else bash -c "$*"; fi; }
if [ ! -f "$STACK/pg/data/PG_VERSION" ]; then
  pgdo "$PGBIN/initdb -D $STACK/pg/data -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null"
fi
pgdo "$PGBIN/pg_ctl -D $STACK/pg/data -o '-p $PGPORT -k $STACK/pg' -l $STACK/pg/pg.log status >/dev/null" || \
  pgdo "$PGBIN/pg_ctl -D $STACK/pg/data -o '-p $PGPORT -k $STACK/pg' -l $STACK/pg/pg.log start >/dev/null"
sleep 2
PSQL="psql -h $STACK/pg -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q"
# 예전 Auth·PostgREST 가 DB 를 잡고 있으면 못 지우므로 먼저 끈다
pkill -f "$STACK/bin/auth" 2>/dev/null || true
pkill -f "$STACK/bin/postgrest" 2>/dev/null || true
sleep 1
$PSQL -c "drop database if exists mes_local with (force)" -c "create database mes_local"
$PSQL -d mes_local <<SQL
do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator login noinherit; end if;
end \$\$;
grant anon, authenticated, service_role to authenticator;
create schema if not exists extensions;
create schema if not exists auth;
grant usage on schema public, extensions to anon, authenticated, service_role;
SQL

# 3) 키
ANON=$(node "$HERE/jwt.mjs" "$SECRET" anon)
SERVICE=$(node "$HERE/jwt.mjs" "$SECRET" service_role)

start_auth() {
  pkill -f "$STACK/bin/auth" 2>/dev/null || true
  sleep 0.5
  cat > "$STACK/auth.env" <<AUTHENV
GOTRUE_API_HOST=127.0.0.1
PORT=9999
API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1
GOTRUE_DB_DRIVER=postgres
GOTRUE_DB_DATABASE_URL='postgres://postgres@127.0.0.1:$PGPORT/mes_local?sslmode=disable&search_path=auth'
GOTRUE_DB_NAMESPACE=auth
GOTRUE_SITE_URL=http://localhost:3000
GOTRUE_URI_ALLOW_LIST=http://localhost:3000/**
GOTRUE_JWT_SECRET=$SECRET
GOTRUE_JWT_EXP=3600
GOTRUE_JWT_AUD=authenticated
GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
GOTRUE_JWT_ADMIN_ROLES=service_role
GOTRUE_DISABLE_SIGNUP=false
GOTRUE_EXTERNAL_EMAIL_ENABLED=true
GOTRUE_MAILER_AUTOCONFIRM=false
GOTRUE_SMTP_HOST=127.0.0.1
GOTRUE_SMTP_PORT=2500
GOTRUE_SMTP_ADMIN_EMAIL=noreply@mes.local
GOTRUE_SMTP_SENDER_NAME=MES
GOTRUE_MAILER_URLPATHS_CONFIRMATION=/auth/v1/verify
GOTRUE_MAILER_URLPATHS_RECOVERY=/auth/v1/verify
GOTRUE_RATE_LIMIT_EMAIL_SENT=1000
GOTRUE_LOG_LEVEL=info
GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true
AUTHENV
  # 현재 셸 환경을 섞지 않고 위 설정만으로 실행한다
  nohup env -i PATH="$PATH" HOME="$HOME" bash -c "set -a; . '$STACK/auth.env'; set +a; exec '$STACK/bin/auth'" \
    > "$STACK/auth.log" 2>&1 < /dev/null &
  for i in $(seq 1 40); do curl -sf http://127.0.0.1:9999/health >/dev/null && return 0; sleep 0.5; done
  echo "Auth 서버가 뜨지 않았습니다: $STACK/auth.log"; exit 1
}

# 4) Auth (GoTrue) — 처음 켤 때 auth 스키마를 만든다
start_auth

# 5) 우리 마이그레이션
$PSQL -d mes_local -c "grant usage on schema auth to anon, authenticated, service_role; grant execute on all functions in schema auth to anon, authenticated, service_role;"
for f in "$ROOT"/supabase/migrations/*.sql; do $PSQL -d mes_local -f "$f"; done
# 마이그레이션이 auth.users 에 트리거를 달았으니 Auth 서버의 연결(캐시된 쿼리)을 새로 연다
start_auth

# 6) PostgREST, 게이트웨이(:54321), 메일 수신기(:2500)
cat > "$STACK/postgrest.conf" <<CONF
db-uri = "postgres://authenticator@127.0.0.1:$PGPORT/mes_local"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = 3001
CONF
pkill -f "$STACK/bin/postgrest" 2>/dev/null || true
nohup "$STACK/bin/postgrest" "$STACK/postgrest.conf" > "$STACK/postgrest.log" 2>&1 < /dev/null &
pkill -f "local-stack/gateway.mjs" 2>/dev/null || true
nohup node "$HERE/gateway.mjs" > "$STACK/gateway.log" 2>&1 < /dev/null &
pkill -f "local-stack/smtp_sink.py" 2>/dev/null || true
nohup python3 "$HERE/smtp_sink.py" > "$STACK/smtp.log" 2>&1 < /dev/null &
sleep 2

# 7) 웹앱 환경변수
cat > "$ROOT/apps/web/.env.local" <<ENV
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$ANON
SUPABASE_SECRET_KEY=$SERVICE
NEXT_PUBLIC_SITE_URL=http://localhost:3000
NEXT_TELEMETRY_DISABLED=1
ENV
echo "로컬 스택 준비 완료. 다음: cd apps/web && pnpm build && pnpm start  →  python3 scripts/local-stack/e2e_m0.py"
echo "받은 메일: $STACK/mail/"
