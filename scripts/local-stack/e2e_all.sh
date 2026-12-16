#!/usr/bin/env bash
# 끝-끝 테스트 전부를 순서대로 (PRD 15장 M7: ★ E2E 전부 통과).
# 먼저: bash scripts/local-stack/up.sh  (로컬 Supabase)
# 사용: bash scripts/local-stack/e2e_all.sh            # 빌드 + 웹 서버 켜기 + 데이터 비우기 + 테스트 전부
#       SKIP_BUILD=1 bash scripts/local-stack/e2e_all.sh  # 이미 빌드했으면
# 결과: 테스트마다 통과/실패 한 줄, 기록은 $STACK_DIR/e2e-logs/, 화면 사진은 $STACK_DIR/shots/
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STACK="${STACK_DIR:-/tmp/mes-stack}"
LOGS="$STACK/e2e-logs"
mkdir -p "$LOGS"
export CHROME_PATH="${CHROME_PATH:-$(ls -d /opt/pw-browsers/chromium-*/chrome-linux*/chrome 2>/dev/null | head -1)}"

cd "$ROOT/apps/web"
if [ -z "${SKIP_BUILD:-}" ]; then
  echo "빌드 중..."
  pnpm build > "$LOGS/build.log" 2>&1 || { echo "빌드 실패: $LOGS/build.log"; exit 1; }
fi
pkill -f "next start" 2>/dev/null; pkill -f "next-server" 2>/dev/null; sleep 1
# AI 검색 테스트(e2e_m6)는 가짜 Claude 서버(127.0.0.1:8765)를 쓴다
(ANTHROPIC_BASE_URL=http://127.0.0.1:8765 ANTHROPIC_API_KEY=test-key nohup pnpm start > "$STACK/web.log" 2>&1 &)
for _ in $(seq 1 40); do curl -sf -o /dev/null http://localhost:3000/login && break; sleep 1; done
curl -sf -o /dev/null http://localhost:3000/login || { echo "웹 서버가 안 켜짐: $STACK/web.log"; exit 1; }

cd "$ROOT"
bash scripts/local-stack/reset.sh > "$LOGS/reset.log" 2>&1

TESTS="e2e_m0 e2e_m1 e2e_m2 e2e_m2_shop e2e_m2_office e2e_m3 e2e_m3b e2e_m4 e2e_m4b e2e_m4c e2e_m5 e2e_m5b e2e_m6 e2e_m7 e2e_m7b e2e_m7c"
pass=0; fail=0; failed=""
for t in $TESTS; do
  start=$(date +%s)
  if timeout 500 python3 "scripts/local-stack/$t.py" > "$LOGS/$t.log" 2>&1; then
    pass=$((pass + 1)); echo "통과  $t ($(( $(date +%s) - start ))초)"
  else
    fail=$((fail + 1)); failed="$failed $t"; echo "실패  $t — $LOGS/$t.log"
    grep -E "Error|assert|line [0-9]+" "$LOGS/$t.log" | tail -3 | sed 's/^/      /'
    # 뒤 테스트는 앞 테스트가 만든 데이터를 쓰므로 여기서 멈춘다
    break
  fi
done
echo "----"
echo "통과 $pass / 전체 $(echo $TESTS | wc -w)"
[ "$fail" -eq 0 ] || { echo "실패:$failed"; exit 1; }
