#!/usr/bin/env bash
# 로컬 스택 데이터만 비운다 (회사·사용자·메일·스크린샷)
STACK="${STACK_DIR:-/tmp/mes-stack}"
psql -h "$STACK/pg" -p 54329 -U postgres -d mes_local -q -c "delete from public.companies; delete from auth.users; delete from public.audit_logs;"
rm -rf "$STACK"/mail/* "$STACK"/shots/* "$STACK"/storage/*
echo "초기화했습니다"
