# CLAUDE.md — DSEM (대성 금형 MES)

Claude Code 가 이 저장소에서 작업할 때 가장 먼저 읽는 파일이다. 자세한 이어받기 기록은 [`docs/HANDOFF.md`](docs/HANDOFF.md).

## 이 프로젝트
- (주)대성엔지니어링(대구 성서공단, 자동차용 **프레스금형** 제조)의 MES. 처음부터 여러 금형회사가 쓸 수 있는 **멀티테넌트 SaaS** 구조.
- 요구사항 전부: [`docs/PRD.md`](docs/PRD.md) — 화면 ID(S01…), 기능 ID(F0…F10), 데이터 구조(8장), 계산 규칙(10장), 완료 기준(11장), 마일스톤(15장).
- 결정 기록: [`docs/DECISIONS.md`](docs/DECISIONS.md) — PRD에 없는 결정은 여기에 한 줄씩 추가.
- 설치 안내(사람용): [`docs/SETUP.md`](docs/SETUP.md).

## 제품 오너와 일하는 방법
- 제품 오너(대표)는 **개발자가 아니다.** 한국어로, 쉬운 말로, 전문용어 없이 설명한다. 기술 용어가 꼭 필요하면 한 줄 풀이를 붙인다.
- "차근차근" 진행을 원한다: 한 번에 한 단계, 끝나면 무엇이 됐는지와 사람이 직접 해야 할 일(계정 설정 등)을 짧게 알려 준다.
- 비밀 키(Supabase Secret key 등)는 채팅에 붙여 넣게 하지 말고 Vercel/로컬 `.env.local` 에만 넣게 안내한다.
- 운영 안정화(유료 요금제, 이중 백업, 장애 알림)는 "나중에" 하기로 했다. 먼저 꺼내지 말 것.

## 절대 바꾸지 않는 규칙 (PRD 0장)
1. 모든 업무 테이블에 `company_id` + Supabase **RLS 로 회사 간 격리**.
2. **AI 검색은 읽기 전용** — AI 가 SQL 을 만들거나 데이터를 쓰지 않는다. 미리 정의한 조회 도구만(PRD 9장).
3. **현장 작업자 화면은 3번 터치 안에 작업 시작.**
4. 진척률·원가·가동률은 사람이 입력하지 않고 작업일보·발주·매출에서 **자동 계산**(PRD 10장).
5. 화면 문구는 한국어, `apps/web/messages/ko.json` 에 모으고 `t()` 로 쓴다. 코드·DB 이름은 영어 snake_case.

## 스택
- Next.js **16.5** (App Router, `cacheComponents: true`) + TypeScript + Tailwind v4, pnpm workspace + Turborepo
- Supabase (Auth 이메일, Postgres + RLS, Storage, Realtime), 배포 Vercel(서울 `icn1`), AI 는 Anthropic Claude API(tool use)
- `apps/web/AGENTS.md`: 이 Next.js 버전은 예전과 다르다. 새 API 를 쓰기 전에 `node_modules/next/dist/docs/` 를 읽을 것.

## 꼭 알아야 할 함정 (이미 겪고 해결함)
- **Cache Components:** 로그인 정보를 읽는 페이지·레이아웃은 `export const instant = false`. Supabase 서버 클라이언트는 `cookies()` 다음 `await io()` 뒤에 만든다(`lib/supabase/server.ts`). 안 그러면 `Date.now()` 사전 렌더 오류. (D-002)
- 미들웨어 파일 이름은 `proxy.ts` (Next 16).
- 서버 액션으로 데이터를 바꾼 뒤 화면 갱신은 `refresh()` (`next/cache`).
- **선택 상자가 있는 편집 표**는 `<form action>` 대신 `onSubmit` + `startTransition(() => action(fd))`. React 19 가 폼을 초기화해 선택 상자가 첫 값으로 돌아간다. (D-005)
- Cache Components 는 이전 화면을 숨겨서 남겨 둔다. 화면 이동 직후 같은 `id` 가 두 개일 수 있으니 테스트에서는 `:visible` 로 고른다.
- 진척률·신호등 같은 계산 캐시는 `lib/metrics.ts` 의 `recalcMolds()` 로만 쓴다. 공정·작업일보를 바꾸는 서버 액션 끝에서 꼭 호출. (D-018)
- 편집 표가 서버 새 값을 받으려면 props→state 동기화(서명 비교) 패턴 사용 (`components/settings/equipment-editor.tsx` 참고).
- 현장 화면(`/shop`)은 로그인 없는 단말도 쓰므로 `lib/shop/session.ts` 의 `getShopActor()` 로 작업자를 확인하고 서비스 키로 읽고 쓴다. 모든 쿼리에 `company_id` 필수. (D-023)
- 설비 상태는 저장하지 않고 화면을 열 때 `packages/core/src/equipment.ts` 의 `equipmentState()` 로 계산한다(D-035). '5초 안 반영'은 `components/auto-refresh.tsx` 3초 새로 그리기(D-034).
- 수신 API(`/api/v1/...`)는 로그인 없이 `x-api-key` 로만 들어온다. `proxy.ts` matcher 에서 빠져 있으니 키 확인을 route 안에서 반드시 먼저 한다. 키 원문은 저장하지 않는다(D-040).
- 변경이력 저장·재작업 공정 추가는 DB 함수(`save_change_record`, `add_rework_task`). 현장 '불량' → 변경 초안은 DB 트리거라 앱 코드에 없다(D-049). 이 트리거는 `next_number` 를 부르므로 서비스 키(또는 회사 사용자)로 쓸 때만 동작한다. 화면의 실제 추가 시간·원가는 저장하지 않고 열 때 계산(D-050).
- 원가는 저장하지 않는다. `lib/data/costs.ts` 가 읽어서 `@mes/core` 의 `moldCost()` 로 계산(D-053). 임률은 꼭 `set_labor_rate` 함수로 저장(같은 날 한 줄 고유 인덱스, D-054).
- 미수금·수주잔고·경영 리포트도 저장하지 않는다(`@mes/core` sales·report, D-058·D-062). 수금 배분 규칙은 DB 트리거가 지키고, 수금+배분 저장은 `save_payment` 함수로(D-059).
- 로컬 스택에 마이그레이션을 손으로 넣었으면 `psql ... -c "notify pgrst, 'reload schema'"` 로 PostgREST 가 새 표를 알게 한다(안 하면 '문제가 생겼습니다').
- 발주 저장·확정·입고·취소는 DB 함수로만(`save_purchase_order` 등, 실패하면 전부 취소). 외주 공정 '완료'는 입고 함수가 바꾸고, 그 뒤 반환된 금형에 `recalcMolds()` (D-045).
- 인쇄 화면은 `app/(print)/` 그룹(메뉴 없음). A4 모양은 `globals.css` 의 `.a4-page`, `.print-table`.
- AI 검색 도구(`lib/ai/tools.ts`)는 조회 함수만 부른다 — 쓰기·SQL 만들기 금지. 날짜·조건 칩·열기 주소는 코드가 만들고 AI 는 기간 낱말만 고른다(D-066). 작업자의 금액 도구 호출은 실행하지 않고 '권한 없음'(D-068).
- 시간이 지나서 생기는 알림은 크론이 아니라 레이아웃의 `after(() => refreshNotifications())` 가 회사별 5분에 한 번 만든다. 새 알림은 `@mes/core` notifications 에 판단을, ko.json `notifications.kind.*` 에 문구를 넣고 `ref_key` 로 중복을 막는다(D-072).
- 현장 화면 버튼은 `size="xl"`(64px, D-079). `e2e_m7c` 가 크기를 잰다.
- 서비스 워커(`public/sw.js`)는 화면을 저장해 두지 않는다(끊겼을 때 `/offline` 만). 로그인 없이 열려야 하는 새 주소는 `lib/supabase/proxy.ts` PUBLIC_PATHS 에 추가(D-075·D-076).
- zod 로 숫자 칸을 받을 때 빈칸 `""` 을 `z.coerce.number()` 에 넣으면 0 이 된다. 빈칸 의미가 있으면 `z.union([z.literal(""), z.number()])`. (D-006)

## 명령어
```bash
pnpm install
pnpm turbo run test typecheck lint          # 전부 통과해야 커밋
PGHOST=... PGPORT=... PGUSER=postgres bash supabase/tests/run-local.sh   # DB 권한 테스트
bash scripts/local-stack/up.sh               # Docker 없이 로컬 Supabase(Auth+PostgREST+메일) + .env.local 자동 작성
cd apps/web && pnpm build && pnpm start &    # 그다음
python3 scripts/local-stack/e2e_m0.py        # 끝-끝 브라우저 테스트 (CHROME_PATH 지정 가능, pip install playwright aiosmtpd)
python3 scripts/local-stack/e2e_m1.py        # M1 (e2e_m0 다음에)
python3 scripts/local-stack/e2e_m2.py        # M2 (e2e_m1 다음에)
python3 scripts/local-stack/e2e_m2_shop.py   # M2 현장 화면 (e2e_m2 다음에)
python3 scripts/local-stack/e2e_m2_office.py # M2 사무 화면·오프라인 (e2e_m2_shop 다음에)
python3 scripts/local-stack/e2e_m3.py        # M3 설비 현황·상세 (e2e_m2_office 다음에)
python3 scripts/local-stack/e2e_m3b.py       # M3 모니터링·API 키·수신 API (e2e_m3 다음에)
python3 scripts/local-stack/e2e_m4.py        # M4 조달: 발주·입고·외주 전환 (e2e_m3b 다음에)
python3 scripts/local-stack/e2e_m4b.py       # M4 변경이력·감사로그 (e2e_m4 다음에)
python3 scripts/local-stack/e2e_m4c.py       # M4 원가·임률 (e2e_m4b 다음에)
python3 scripts/local-stack/e2e_m5.py        # M5 매출·수금·미수·붙여넣기 (e2e_m4c 다음에)
python3 scripts/local-stack/e2e_m5b.py       # M5 경영 리포트·PDF·엑셀 (e2e_m5 다음에)
python3 scripts/local-stack/e2e_m6.py        # M6 AI 검색 (e2e_m5b 다음에, 웹 서버를 ANTHROPIC_BASE_URL=http://127.0.0.1:8765 ANTHROPIC_API_KEY=test-key 로 켤 것)
python3 scripts/local-stack/e2e_m7.py        # M7 알림·전체 데이터 내려받기 (e2e_m6 다음에)
python3 scripts/local-stack/e2e_m7b.py       # M7 설치 앱·새 버전 배너 (e2e_m7 다음에)
python3 scripts/local-stack/e2e_m7c.py       # M7 완료 기준 보충 (e2e_m7b 다음에)
bash scripts/local-stack/e2e_all.sh          # 위 E2E 16개를 빌드부터 한 번에 (항목별 근거: docs/ACCEPTANCE.md)
python3 scripts/demo/gen_seed_demo.py        # 데모 회사 SQL(supabase/seed_demo.sql) 다시 만들기, 지우기는 seed_demo_remove.sql
bash scripts/local-stack/reset.sh            # 테스트 데이터 비우기
```
- 로컬 스택 주의: 예전 프로세스가 같은 포트(9999 등)를 잡고 있으면 이상한 오류가 난다. `pgrep -af auth` 로 확인 후 정리.
- 새 마이그레이션은 `supabase/migrations/YYYYMMDDHHMMSS_이름.sql` 로 추가하고, `supabase/tests/` 에 RLS 테스트를 같이 쓴다.

## 일하는 순서
- 마일스톤 순서(PRD 15장): M0(완료) → M1 수주·금형(완료) → M2 공정·작업일보(완료) → M3 설비·모니터링(완료) → M4 조달·변경·원가(완료) → M5 매출·리포트(완료) → M6 AI 검색(1부 완료, 2부 진짜 Claude 연결은 대표 결정으로 보류 D-071) → **M7 마무리**(1부 알림·내려받기 완료, 2부 PWA·새 버전 배너·데모 데이터 완료, 3부 E2E 전체·완료 기준 완료). 남은 것: 작업자 하루 시범, 보류 항목(D-071·D-039·D-015).
- 각 마일스톤 끝: PRD 11장 완료 기준 체크 → 단위·RLS·E2E 테스트 → 스크린샷으로 화면 확인 → `README.md` 화면 표와 `lib/nav.ts` 의 `milestone` 표시 갱신.
