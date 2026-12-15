#!/usr/bin/env bash
# 로컬 Postgres에 마이그레이션을 새로 적용하고 RLS 테스트를 돌린다.
# 사용: PGHOST=/tmp/pgtest PGPORT=54329 PGUSER=postgres bash supabase/tests/run-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=mes_test
dropdb --if-exists "$DB"
createdb "$DB"
export PGDATABASE="$DB"
psql -q -v ON_ERROR_STOP=1 -f tests/00_local_supabase_stub.sql
for f in migrations/*.sql; do
  echo "▶ $f"
  psql -q -v ON_ERROR_STOP=1 -f "$f"
done
for f in tests/*_test.sql; do
  echo "▶ $f"
  psql -q -v ON_ERROR_STOP=1 -f "$f"
done
