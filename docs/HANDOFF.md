# 이어받기 기록 (claude.ai 채팅 → Claude Code)

작성: 2026-12-15. claude.ai 채팅에서 PRD 작성과 M0 개발까지 했고, 이 저장소에서 Claude Code 로 이어서 한다.

---

## 1. 제품 오너가 원한 것 (원래 요청)
- 대성엔지니어링 회사용 MES 를 AI 코딩으로 직접 만들고 싶다. 개발은 모른다(바이브 코딩으로 사이트를 한 번 만들어 봤고 Supabase·GitHub 써 봄).
- 레퍼런스: **high-one.net**, 벤치마킹: **코체인솔루션스 금형ERP/MES** 와 다른 업체들.
- "가장 사용하기 쉽고 편하지만 핵심 기능은 모두 구현"이 목표.
- 핵심 기능 9개: ① 금형 생산관리 ② 작업일보 ③ 스마트공장화 ④ 수주매출관리 ⑤ 공급조달관리 ⑥ 변경이력관리 ⑦ 금형제작원가관리 ⑧ 생산현황모니터링 ⑨ 경영자리포트
- **AI 로 편하게 검색**("이번 주 납기 늦어지는 금형 보여줘")하고 싶다.
- 예전부터 말한 바람: 빠르고 가벼운 MES, 작업일보·개발일정 대비 실적·원가·가동률 분석이 꼭 필요. 다른 업체에서 본 것(결재부터 작업일보까지 공정 연결, 메일 당겨오기, 작업자가 직접 입력하는 검사결과)을 벤치마킹하고 싶다. AI 분석·관리 기능, **3D 포함 도면 저장**도 원한다.

## 2. PRD 쓰기 전 확인한 답 (그대로 반영됨)
| 질문 | 답 |
|---|---|
| MVP 범위 | "위 3개" 표현은 빼라 → **9개 기능 전부 + 이메일 로그인/회원가입** 을 MVP 로 (각 기능은 가장 단순하게) |
| 앱 형태 | "**SaaS 느낌으로 연동이 되게**" → 멀티테넌트 웹앱 + PWA (PC·태블릿·폰 브라우저) |
| AI 자연어 검색 | **MVP 에 포함** (읽기 전용) |
| 작업일보 입력 | **작업자가 태블릿/폰으로 직접** → 공용 태블릿은 이름 타일 + PIN 4자리 "현장 단말 모드"도 추가 |
| 외국어 화면 | 선택 안 함 → 한국어만, 문구는 `ko.json` 에 모아 다국어 대비 |

이번엔 안 하는 것(설비 자동수집 장치, APS 최적화, 협력사 포털, 전자결재, 메일 당겨오기, 3D 웹 뷰어, 다국어 등)은 PRD 6장.

## 3. 조사 결과 요약 (PRD 2장에 자세히)
- **high-one.net**: robots 설정으로 자동 열람이 막혀 직접 확인 못 함. 제품 오너가 준 "금형생산관리 업무흐름" 그림(협업 → 기준정보 → 관리 → 계획·스케줄 → 협업생산실행 → 제어/분석 6층)으로 분석.
- 9개 기능 이름이 **코체인솔루션스 금형ERP/MES** 소개 페이지 섹션명과 거의 일치. 코체인은 고객사 홈페이지에서 접속해 내부 시스템처럼 쓸 수 있다고 안내 → high-one.net 은 코체인 계열이거나 같은 구조일 가능성(추정). 코체인 고객사 목록엔 하이원 없음.
- 코체인 구현 방식: 클라우드 SaaS, 수주형 특화, 표준공정 템플릿 + CAPA 고려 자동 스케줄링·납기 예측, 엑셀·탐색기형 UI, 터치 단말 실적 입력, 현장 대형 모니터, 원가 3계정(재료·외주가공·내부공정), 설비효율 지표, CNC 수집 별도 모듈(MMAS). 자연어 검색은 확인 안 됨 → 우리 차별점.
- 그 밖에 더모모스, 시너지시스템즈, JNKC, 화천 AI MES, ProShop, Tebis ProLeiS, Plex, MoldMaking Technology, 협업적 금형 MES 논문 검토.
- 제품 오너가 하이원 담당자에게 물어볼 질문 목록도 드렸음(누가 만들었나, 웹/설치형, 서버 위치, DB 종류, 도면 저장, 백업, 데이터 내보내기, 설비 수집 방식, 실제 현장 입력률 등).

## 4. 스택 결정과 안정성 논의
- 스택: Next.js + Supabase(서울) + Vercel(서울 `icn1`) + pnpm/Turborepo + Claude API. PRD 13장.
- "Vercel·Supabase 로 안정적이냐"는 질문에: 이 규모엔 충분하나 **운영은 무료 요금제로 하면 안 됨**(Supabase 무료는 7일 비활동 시 일시정지·자동 백업 없음, 파일 50MB 제한 / Vercel Hobby 는 비상업용), Pro 는 SLA 없음, 공장 인터넷 끊김 대비(오프라인 큐, LTE 백업 공유기, 종이 양식), 이중 백업, 장애 알림을 권함.
- 제품 오너 답: "**그건 나중에 생각하고 지금부터 차근차근 만들자.**" → 개발 단계는 무료 요금제로 진행. 운영 전에 다시 꺼낸다.

## 5. 지금 상태 — M0(기반) 완료
커밋 `M0 기반: …` 하나. 검증 완료:
- `pnpm turbo run test typecheck lint` 통과 (core 단위 테스트 12개)
- `supabase/tests/m0_rls_test.sql` 통과: 회사 간 격리, 작업자에게 거래처·임률 숨김, 초대·승인, 마지막 관리자 보호, PIN 해시 비공개·3회 잠금, 감사로그, 자동 번호, 익명 차단
- 로컬 작은 Supabase + 실제 크롬으로 `e2e_m0.py` 끝까지 통과(서버 오류 0): 가입 → 인증메일 → 회사 만들기 → 마법사 4단계 → 초대코드 → 2번째 사용자 합류·승인 대기 → 관리자 승인 → 자동 이동 → 권한 거부 → 알림 → 모바일 메뉴 → 틀린 비밀번호 → 비밀번호 재설정. `token_hash` 메일 링크를 다른 브라우저에서 여는 것도 확인.

만든 것:
| 영역 | 파일 |
|---|---|
| DB | `supabase/migrations/20261215000001_m0_base.sql` — 회사·프로필·소속·초대·작업자·PIN·현장단말·번호·거래처·설비·공정·템플릿·임률·비가동사유·불량유형·감사로그·알림, RLS, RPC(`create_company`, `create_invite`, `join_company`, `set_member`, `switch_company`, `set_worker_pin`, `verify_worker_pin`, `workers_with_pin`, `next_number`), 회사 기본 데이터(공정 15·템플릿 4·불량 7·비가동 6) |
| 인증 | `app/(auth)/*`, `app/auth/confirm/route.ts`, `proxy.ts`, `lib/supabase/*`, `lib/auth.ts` (`getContext`, `requireMember`) |
| 흐름 | `/start`(갈림길), `/pending`(10초 자동 확인), `/onboarding`(4단계) |
| 업무 화면 | `app/(app)/layout.tsx`(메뉴·상단바), 홈, 설정(회사·사용자·작업자·설비·템플릿), 알림 |
| 공통 | `components/ui.tsx`, `components/settings/*`, `lib/actions/settings.ts`, `lib/data/settings.ts`, `lib/nav.ts`, `lib/i18n.ts` |
| 계산 | `packages/core/src/calendar.ts` (근무일, 작업시간 점심 제외) |

아직 없는 것: 감사로그 화면(S62 — M4), 회사 기본 임률 외 공정별 임률 화면(S72 — M4).

## 6. 배포 상태 (2026-12-15 완료)
- GitHub: `PARKS-ADMIN/dsem` (main). Claude GitHub App 설치됨, Vercel GitHub App 설치됨 → main 에 올리면 자동 배포.
- Supabase: 조직 `dsem`, 프로젝트(서울), M0 마이그레이션 실행 완료. Auth Site URL `https://dsem.vercel.app`, Redirect `https://dsem.vercel.app/**`. 메일 템플릿은 SMTP 없이는 수정 불가라 기본 템플릿 사용 중(D-010).
- Vercel: 팀 `dsem1`(Hobby), 프로젝트 `dsem`, Root `apps/web`, 주소 **https://dsem.vercel.app**. 환경변수 3개(URL·PUBLISHABLE·SECRET). `NEXT_PUBLIC_SITE_URL` 은 비움(`VERCEL_PROJECT_PRODUCTION_URL` 사용).
- 제품 오너가 첫 가입·회사 "(주)대성엔지니어링" 생성·마법사 완료. 설비·작업자는 아직 0.

## 6-1. M1(수주·금형) 완료 — 2026-12-15
- DB: `supabase/migrations/20261216000001_m1_orders_molds.sql` — `orders`, `molds`, `mold_finance`(금액, 작업자 못 봄), `mold_parts`, `documents`(리비전), 감사 트리거, RPC(`save_order`, `add_mold`, `clone_mold`, `save_mold_parts`, `save_template`, `copy_template`, 모두 security invoker), 비공개 버킷 `documents`.
- 화면: 거래처(S54), 수주 목록·등록·상세(S20~S22), 금형 목록 표/칸반(S30), 금형 상세 개요·파트리스트·도면(S31), 공정 템플릿(S33). 결정 D-011~D-017.
- 계산: `packages/core/src/orders.ts` (부가세, 배분 차이, 엑셀 붙여넣기 해석, D-day).
- 검증: core 단위 테스트 23개, `m1_rls_test.sql`(회사 간 격리·작업자 금액 숨김·임원 읽기 전용·교차 회사 FK 차단), `e2e_m1.py`(실제 크롬: 거래처 → 수주+금형 4개 → 엑셀 → 납기 변경 연동 → 칸반 끌어 놓기 → 개요 저장·담당자 → 파트 30줄 붙여넣기 → 도면 올리기·리비전·내려받기 → 복제 → 금형 추가·취소 → 템플릿 순서 바꾸기·복제 → 사무직원 권한 → 휴대폰 화면).
- 로컬 스택 게이트웨이(`gateway.mjs`)가 파일 저장소 서명 주소를 흉내 낸다(올리기·정보·내려받기).
- 제품 오너가 할 일: M1 SQL 파일을 Supabase SQL Editor 에서 실행.

## 6-2. M2 진행 — 1부(공정·일정) 완료 2026-12-17
- DB: `supabase/migrations/20261217000001_m2_tasks_worklogs.sql` — `mold_tasks`, `work_logs`(작업자당 진행 중 1개, `client_event_id` 중복 방지), `work_log_pauses`, `downtime_events`(설비당 진행 중 1개), RPC `save_mold_tasks`, `clone_mold` 가 공정도 복사, 감사로그가 계산 캐시 칸은 무시, `my_worker_ids()`(작업자 계정 ↔ 작업자 명단).
- 계산: `packages/core/src/schedule.ts` — 납기 역산 배치(10.6), 진척률·예상완료(10.2), 신호등(10.3), 부하 나누기(10.7). 서버 캐시 갱신 `apps/web/lib/metrics.ts` (D-018, D-019).
- 화면: 금형 상세 공정·일정 탭(`components/molds/tasks-editor.tsx`, `task-gantt.tsx`), 개요 탭 공정 진행 요약.
- 테스트: core 40개, `m2_rls_test.sql`, `e2e_m2.py`.
- 제품 오너 할 일: M2 SQL 파일 실행.

## 6-2b. M2 2부(현장 화면) 완료 2026-12-18
- DB: `supabase/migrations/20261218000001_m2_shop.sql` — `save_mold_tasks` 에 담당 작업자(키가 없으면 그대로), 버킷 `work-photos`. 여러 번 실행해도 안전.
- 사용자 확인: `lib/shop/session.ts` — 단말 토큰 쿠키(DB 엔 해시) → 회사, PIN 성공 시 12시간 서명 쿠키 → 작업자. 단말이 로그인보다 우선. 개인 폰은 `workers.user_id` 로 연결된 로그인 사용자 (D-023).
- 기록: `lib/actions/shop.ts` 서버 액션(`startWork`, `pauseWork`, `resumeWork`, `finishWork`, `prepareWorkPhoto`, `startDowntime`, `endDowntime`, `kioskLogin` …)이 서비스 키로 쓰고 모든 쿼리에 `company_id`. 끝에 `recalcMolds`. 조회 `lib/data/shop.ts`.
- 화면: `app/shop/page.tsx`(S40), `app/shop/finish/[logId]/page.tsx`(S41), `components/shop/*`(타일·PIN, 진행 카드·타이머, 시작 확인, 다른 작업 찾기, 비가동 창, 종료 입력), 설정 `/settings/kiosk`, 작업자 표에 '연결 계정', 공정 표에 '담당' 칸. worker 역할 홈 `/` → `/shop`.
- `proxy.ts` 공개 경로에 `/shop` 추가(단말은 로그인 없음 — 화면이 직접 확인). 로그아웃은 이 기기만(`scope: local`, D-026).
- 테스트: `m2_shop_test.sql`, `e2e_m2_shop.py`(단말 등록 → 로그아웃 → 타일·PIN 잠금 → 3번 터치 시작 → 일시정지 → 다른 작업 시작 시 자동 종료 → 불량 종료+사진 → 비가동 → 개인 폰 → 단말 해제).
- 제품 오너 할 일: 4번 SQL 실행, 공장 태블릿에서 관리자로 로그인 → 설정 › 현장 단말 → 등록.

## 6-2c. M2 3부(사무 화면·오프라인) 완료 2026-12-19 — M2 끝
- 새 SQL 없음 (기존 테이블만 씀).
- 계산: `packages/core/src/worklogs.ts` — 이상 배지(종료 누락·12시간 초과·시간 겹침·시각 수정됨), 부하표(10.7), 막대 옮기기(`shiftBar`)·뒤 공정 밀기(`pushFollowing`). 테스트 포함 core 52개.
- 화면: `/schedule`(S32, `components/schedule/schedule-board.tsx`), `/dispatch`(S34, `components/dispatch/dispatch-board.tsx`), `/work-logs`(S43, `components/worklogs/work-log-table.tsx`), 인쇄 `app/(print)/dispatch/print`, `app/(print)/work-logs/print`(메뉴 없는 A4 레이아웃, `globals.css` 의 `.a4-page`), 엑셀 `/work-logs/export`(CSV), 금형 작업실적 탭.
- 서버 액션: `lib/actions/schedule.ts`(일정 저장·다시 역산·배정·어제 미완료), `lib/actions/worklogs.ts`(대리 입력·수정·승인·상세). 조회 `lib/data/schedule.ts`, `lib/data/worklogs.ts`, `lib/data/refs.ts`.
- 오프라인(F2-7): `lib/shop/offline.ts` — 시작·일시정지·다시 시작·종료를 localStorage 대기열에 순서대로, 연결되면 자동 전송. 서버 액션이 누른 시각(`at`)과 시작 clientEventId 로 기록을 찾는다. 재전송해도 중복 없음. 연결이 없을 때 종료는 간단 종료 창(사진 없음).
- 로컬 게이트웨이: 여러 파일 한 번에 서명(`createSignedUrls`) 흉내 추가.
- 테스트: `e2e_m2_office.py`.

## 6-3. M3 1부(설비 현황·상세) 완료 2026-12-20
- SQL: `supabase/migrations/20261220000001_m3_equipment.sql` — 수신 이벤트(`equipment_events`), API 키(`api_keys`, sha256 만 저장), 분당 호출 수(`api_key_usage`, `api_key_hit()` 서버 전용), 설비 상태 변경은 감사로그 제외. 2부(수신 API)에 필요한 표까지 미리 만들었다. 테스트 `supabase/tests/m3_equipment_test.sql`.
- 계산: `packages/core/src/equipment.ts` — 지금 상태 규칙(D-035), 작업일보·이벤트 → 가동 구간, 하루 가동시간·가동률(10.5, D-038), 타임라인, 비가동 사유 순위, 일·주·월 막대, 공정 단계 → 금형 상태(D-036). core 테스트 67개.
- 화면: `/equipment`(S50), `/equipment/[id]`(S51). 조회 `lib/data/equipment.ts`(서비스 키, D-037), 서버 액션 `lib/actions/equipment.ts`(정보 수정·PC 비가동 등록·끝). 3초 자동 갱신 `components/auto-refresh.tsx`(D-034).
- 현장 작업 시작 때 금형 상태 자동 변경: `lib/actions/shop.ts` 의 `advanceMoldStatus`.
- 테스트: `e2e_m3.py` (폰으로 시작 → PC 현황 5초 안 '가동' 확인).
- 운영 데이터: 제품 오너가 주간 업무보고 엑셀(금형 35건)·회사소개서 설비 15대를 SQL Editor 로 넣었다. 와이어컷·방전·연삭 공정은 회사에서 하지 않아 '사용 안 함'(P08~P10).

## 6-4. M3 2부(API 키·수신 API·모니터링) 완료 2026-12-21 — M3 끝
- 새 SQL 없음(1부 SQL 에 표가 이미 있다).
- API 키: `lib/api-keys.ts`(만들기·해시), `lib/actions/api-keys.ts`, 화면 `/settings/api-keys`(관리자만, D-040).
- 수신 API: `app/api/v1/equipment/events/route.ts` — 401(키 없음·틀림·폐기) / 400(JSON·형식) / 422(없는 설비 코드) / 429(분당 600회) / 202. 본문 검사는 `packages/core/src/ingest.ts`(D-041). 받으면 `equipment_events` 에 쌓고 `equipment.status`(source='api') 갱신. 수신 신호는 12시간 동안 유효(D-035).
- 모니터링 S80 `/monitor`: 조회 `lib/data/monitor.ts`, 칸 색 `packages/core/src/monitor.ts`(D-042). TV 모드는 미룸(D-039).
- 테스트: `e2e_m3b.py` (모니터링 2.4초 반영, 키 발급·해시 저장, 401·400·422·202·429, 폐기 후 401). core 테스트 78개.

## 6-5. M4 1부(조달: 발주·입고) 완료 2026-12-22
- SQL: `supabase/migrations/20261221000001_m4_procurement.sql` (두 번 실행해도 됨) — `purchase_orders`, `purchase_order_items`, 작업자 못 봄(RLS), 감사로그, DB 함수 `save_/confirm_/receive_/cancel_purchase_order`(D-044~D-046), `notify_overdue_purchase_orders`(서버 전용, D-047). 테스트 `supabase/tests/m4_procurement_test.sql`.
- 계산: `packages/core/src/procurement.ts` (금액·세액·납기 색). core 테스트 83개.
- 화면: `/procurement`(S52), `/procurement/new`·`/procurement/[id]`(S53), 발주서 `app/(print)/procurement/[id]/print`. 데이터 `lib/data/procurement.ts`, 액션 `lib/actions/procurement.ts`, 부품 `components/procurement/*`.
- 금형 화면: 조달 탭, 파트리스트 체크 → [선택 부품 발주 만들기], 공정 체크 → [외주로 전환]. 홈에 '납기 지난 발주' 카드.
- `lib/metrics.ts`: 작업일보 없는 외주 공정의 실적 시작·종료를 지우지 않게 고침.
- 테스트: `e2e_m4.py`.

## 6-6. M4 2부(변경이력·감사로그) 완료 2026-12-23
- SQL: `supabase/migrations/20261222000001_m4_changes.sql` (두 번 실행해도 됨) — `change_records`(D-048), `mold_tasks.change_record_id` 외래키, 작업자 못 봄(RLS), 감사로그, DB 함수 `save_change_record`·`add_rework_task`(D-050), 작업일보 '불량' → 변경 초안 트리거 `work_log_defect_change`(D-049). 테스트 `supabase/tests/m4_changes_test.sql`(★ 금형 납기 12/20 → 12/24 감사로그 확인 포함).
- 계산: `packages/core/src/changes.ts` — 임률 고르기 `pickRate`(PRD 10.4, 3부 원가에서도 씀), 재작업 실제 시간·원가, 미청구 합계, 상위 3. core 테스트 90개.
- 화면: `/changes`(S60), `/changes/new`·`/changes/[id]`(S61), `/settings/audit`(S62). 데이터 `lib/data/changes.ts`·`lib/data/audit.ts`, 액션 `lib/actions/changes.ts`, 부품 `components/changes/*`, [변경 기록] 버튼 `components/audit-link.tsx`(금형·수주·발주·변경 상세).
- 테스트: `e2e_m4b.py`.

## 6-7. M4 3부(원가·임률) 완료 2026-12-24 — M4 끝
- SQL: `supabase/migrations/20261223000001_m4_costs.sql` (두 번 실행해도 됨) — 기타 비용 `cost_adjustments`(D-055), 임률 같은 날 한 줄 고유 인덱스(기존 중복은 최신만 남김), 임률 저장 함수 `set_labor_rate`(D-054). 테스트 `supabase/tests/m4_costs_test.sql`.
- 계산: `packages/core/src/costs.ts` — `moldCost`(PRD 10.4 전부), 원가율 색. core 테스트 98개(★ MCT 120분 × 60,000원 = 120,000원 포함).
- 화면: `/costs`(S70), `/costs/[id]`(S71), `/settings/rates`(S72), 금형 원가 탭. 데이터 `lib/data/costs.ts`, 액션 `lib/actions/costs.ts`, 부품 `components/costs/*`. 회사 정보·설비 화면의 임률 저장도 `set_labor_rate` 로 바꿈.
- 테스트: `e2e_m4c.py`.

## 6-8. M5 1부(매출·수금·미수) 완료 2026-12-25
- SQL: `supabase/migrations/20261224000001_m5_sales.sql` (두 번 실행해도 됨) — `sales`·`payments`·`payment_allocations`, 보기 관리자·사무·경영자 / 쓰기 관리자·사무(RLS), 감사로그, 배분 규칙 트리거(D-059), 수금 저장 함수 `save_payment`. 테스트 `supabase/tests/m5_sales_test.sql`.
- 계산: `packages/core/src/sales.ts` — 미수금·30/60/90일 구간·월별·고객사별·수주잔고·자동 배분·엑셀 붙여넣기 읽기. core 테스트 110개.
- 화면: `/sales`(S23 탭 5개), `/sales/new`(S24), `/sales/payments/new`(S25), `/sales/export`(CSV), `/orders/paste`(붙여넣기). S20 목록에 매출액·미수금, S22 상세에 매출·수금 내역·변경·청구 대상. 데이터 `lib/data/sales.ts`, 액션 `lib/actions/sales.ts`, 부품 `components/sales/*`, `components/orders/paste-import.tsx`. 메뉴 '수주·매출'이 `/sales` 에서도 강조(`nav.ts` 의 `also`).
- 테스트: `e2e_m5.py`.

## 6-9. M5 2부(경영 리포트) 완료 2026-12-26 — M5 끝
- SQL 없음(새 테이블 없음).
- 계산: `packages/core/src/report.ts` — 기간(이번 달·지난달·이번 분기·올해·직접 선택), 전기·전년 동기, 증감률, 납기준수율, 평균 원가율, 손익 상위·하위. core 테스트 120개.
- 데이터: `lib/data/report.ts`(`getReport`, D-062), 설비 기간 가동률 `getUtilization`(`lib/data/equipment.ts`, D-063). 요약 문장 `lib/report-summary.ts`, 주소 조건 `lib/report-filters.ts`.
- 화면: `/report`(S90), `/report/print`(A4 가로 2장, 브라우저 'PDF로 저장'), `/report/export`(CSV). 부품 `components/report/*`. 근거 링크 규칙 D-064.
- 테스트: `e2e_m5b.py`(경영진 보기 전용 포함 — 실행 중 manager 를 잠깐 executive 로 바꿨다 되돌림).

## 6-10. M6 1부(AI 검색 창·도구) 완료 2026-12-27
- SQL: `supabase/migrations/20261226000001_m6_ai.sql` (두 번 실행해도 됨) — `ai_queries`(내 질문만 보기·쓰기, 관리자는 회사 전체 보기, 고칠 수 있는 칸은 👍👎 하나). 테스트 `supabase/tests/m6_ai_test.sql`.
- 계산: `packages/core/src/ai.ts` — 기간 낱말(이번 주 = 월~일), 조건 칩 글자, 이름 찾기·되묻기 후보. core 테스트 128개.
- 서버: `lib/ai/tools.ts`(읽기 전용 도구 10개, PRD 9.3), `lib/ai/search.ts`(Claude 도구 사용 반복 최대 3번·15초·낱말 검색 대신하기), `app/api/ai/search/route.ts`, `lib/actions/ai.ts`(👍👎·최근 검색). 결정 D-065~D-070.
- 화면: `components/ai/search-panel.tsx`(상단 검색창·Ctrl+K). 금형 목록에 납기 기간·신호등 조건(D-070).
- 테스트: `e2e_m6.py` — 가짜 Claude 서버(127.0.0.1:8765)를 띄우므로 웹 서버를 `ANTHROPIC_BASE_URL=http://127.0.0.1:8765 ANTHROPIC_API_KEY=test-key pnpm start` 로 켠다.

## 6-11. M6 2부(진짜 Claude 연결) — 보류 (D-071)
- 대표가 유료 충전을 아직 원하지 않음. 할 때: 대표가 Claude Console 에서 API 키를 만들어 Vercel 환경변수 `ANTHROPIC_API_KEY` 에 넣는다(채팅에 붙여 넣지 않게). 필요하면 `AI_MODEL`.
- `pnpm test:ai`: PRD 9.4 테스트 질문 20개를 진짜 모델로 돌려 기대 도구·조건과 비교(18개 이상 통과). 평균 5초 확인.

## 6-12. 운영 DB 정리 2026-12-28
- 대표의 Supabase 에는 4(M2 현장)·7·8·9·10번 SQL 이 빠져 있었다. 한 번에 넣는 파일로 적용 완료 → 10개 모두 있음 확인.
- 점검 SQL(어느 단계까지 들어갔나): 표 이름 존재 여부로 확인한다(`to_regclass('public.ai_queries')` 등).

## 6-13. M7 1부(알림·전체 데이터 내려받기) 완료 2026-12-28
- SQL: `supabase/migrations/20261227000001_m7_notifications.sql` (두 번 실행해도 됨) — `notifications.ref_key`(중복 방지), `companies.notified_at`(5분 점검), 고객 변경요청 즉시 알림 트리거, 발주 납기 알림 함수 교체. 테스트 `m7_notifications_test.sql`.
- 계산: `packages/core/src/notifications.ts`(무엇을 알릴지). 서버: `lib/notify.ts`(레이아웃에서 `after()`), `app/(app)/notifications/open/[id]/route.ts`. 화면: `components/notification-bell.tsx`. 결정 D-071~D-074.
- 내려받기: `app/(app)/settings/export/route.ts` + `lib/zip.ts`.
- 테스트: `e2e_m7.py`(e2e_m6 다음).

## 6-14. M7 2부(설치 앱·새 버전 배너·데모 데이터) 완료 2026-12-29
- 설치 앱: `app/manifest.ts`, `public/icons/`, `app/apple-icon.png`, `app/icon.svg`, `public/sw.js`, `components/pwa.tsx`, `app/open/route.ts`, `app/offline/page.tsx`. 결정 D-075.
- 배너: `components/app-banners.tsx`(사무 `app-shell`, 현장 `app/shop/layout.tsx`), `app/api/version/route.ts`, `next.config.ts` 의 `APP_VERSION`. D-076.
- 낡은 신호등 매일 다시 계산: `lib/notify.ts`. D-077.
- 데모: `python3 scripts/demo/gen_seed_demo.py` → `supabase/seed_demo.sql`(만들 회사 주인 이메일은 파일 맨 위 `demo_opt`), 지우기 `seed_demo_remove.sql`. D-078.
- 새 DB 마이그레이션 없음. 테스트 `e2e_m7b.py`(e2e_m7 다음).
- 함께 고침: 정의 안 된 남색 단계(brand-200·300·400·800)를 `globals.css` 에 추가(버튼 글씨가 안 보이던 곳), 홈의 오래된 "다음 단계(M2)" 안내 삭제.

## 6-15. M7 3부(완료 기준 점검) 완료 2026-12-30 — M7 개발 끝
- 끝-끝 테스트 전부: `bash scripts/local-stack/e2e_all.sh` (16개, 약 3분). 새 테스트 `e2e_m7c.py` = 다른 테스트가 안 보던 완료 기준.
- PRD 11장 항목별 근거: [`ACCEPTANCE.md`](ACCEPTANCE.md) — 75개 중 확인 71, 조건부 2(50MB 파일·AI 속도), 보류 2(TV 모드·AI 20문항).
- 현장 버튼 64px(D-079). 작업자 하루 시범 안내: [`현장_태블릿_하루_사용_안내.md`](현장_태블릿_하루_사용_안내.md).

## 6-16. 바로 다음 할 일
- 대표님: 작업자 1명 태블릿 하루 시범 → 점검표 답·불편한 화면 사진을 받아 고치기.
- 보류 중(대표 결정 기다림): M6 2부 진짜 Claude 연결(D-071), TV 모드(D-039), 큰 파일용 요금제(D-015).

## 7. 제품 오너에게 나중에 받아야 할 것 (PRD 16.2)
- 실제 공정 목록과 공정별 표준시간(현재 예시 8시간), 설비 목록·시간당 임률
- 기존 엑셀(수주·금형·매출) 이전 여부, 도메인(서비스 이름은 DSEM 으로 정함), 작업일보 인쇄 양식 필수 칸
