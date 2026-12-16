# DSEM — 대성엔지니어링 금형 MES

프레스금형 회사를 위한 클라우드 생산관리 시스템. 요구사항은 [`docs/PRD.md`](docs/PRD.md), 이어받기 기록은 [`docs/HANDOFF.md`](docs/HANDOFF.md), 처음 설치는 [`docs/SETUP.md`](docs/SETUP.md), 개발 중 결정은 [`docs/DECISIONS.md`](docs/DECISIONS.md)를 본다.

## 지금까지 만든 것 (M0 기반 + M1 수주·금형 + M2 공정·작업일보)

| 화면 | 주소 | 상태 |
|---|---|---|
| S01 로그인 | `/login` | 완료 |
| S02 회원가입 (새 회사 / 초대코드) | `/signup` | 완료 |
| S03 이메일 인증 안내·재발송 | `/signup/verify` | 완료 |
| S04 비밀번호 재설정 | `/reset-password` | 완료 |
| S05 승인 대기 (10초마다 자동 확인) | `/pending` | 완료 |
| S06 회사 설정 마법사 4단계 | `/onboarding` | 완료 |
| 로그인 후 갈림길 | `/start` | 완료 |
| S10 홈 (M0 판) | `/` | 완료 |
| 설정: 회사·사용자·작업자 PIN·설비·템플릿 | `/settings/*` | 완료 |
| 알림 | `/notifications` | 완료 |
| S20 수주 목록 (필터·합계·엑셀, 매출액·미수금 칸, 엑셀에서 붙여넣기) | `/orders`, `/orders/paste` | 완료 (붙여넣기·매출 칸 M5-1) |
| S21 수주 등록·수정 (고객사 바로 추가, 금형 빠른 추가) | `/orders/new`, `/orders/[id]/edit` | 완료 |
| S22 수주 상세 (매출액·미수금, 매출·수금 내역, 변경·청구 대상) | `/orders/[id]` | 완료 (첨부는 나중) |
| S23 매출·수금 현황 (월별·고객사별·미수금 30/60/90일·수주잔고·내역, 엑셀) | `/sales` | 완료 (M5-1) |
| S24 매출 등록 (세액 10% 자동) | `/sales/new` | 완료 (M5-1) |
| S25 수금 등록 (여러 매출에 나눠 배분, 오래된 것부터 자동) | `/sales/payments/new` | 완료 (M5-1) |
| S30 금형 목록 (표 / 칸반 끌어 놓기) | `/molds` | 완료 |
| S31 금형 상세 (개요·파트리스트·도면 탭, 복제, 취소) | `/molds/[id]` | 완료 (실적·조달·변경·원가 탭은 M2~M4) |
| S31 공정·일정 탭 (템플릿으로 공정 만들기·납기 역산·설비 자동 선택·미니 간트) | `/molds/[id]?tab=process` | 완료 (M2-1) |
| S32 공정계획 (금형별·설비별 간트, 막대 끌어 옮기기·길이 조정, 뒤 공정 같이 미루기, 설비 부하표, 경고 패널, 선택 금형 다시 계산) | `/schedule` | 완료 (M2-3) |
| S34 작업지시 (끌어 놓아 배정, 어제 미완료 가져오기) · 작업지시서 인쇄 | `/dispatch`, `/dispatch/print` | 완료 (M2-3) |
| S43 작업일보 관리 (작업자·설비·금형별, 이상 배지, 대리 입력, 상세 수정·사진·변경 기록, 선택 승인, 엑셀) | `/work-logs` | 완료 (M2-3) |
| S44 작업일보 인쇄 (A4, 작업자별) | `/work-logs/print` | 완료 (M2-3) |
| S31 금형 작업실적 탭 | `/molds/[id]?tab=work` | 완료 (M2-3) |
| 현장 오프라인 저장 (연결 끊기면 기기에 저장 → 자동 전송, 중복 없음) | `/shop` | 완료 (M2-3) |
| S40 현장 작업 홈 (작업자 타일+PIN, 오늘 내 작업, 시작·일시정지, 다른 작업 찾기) | `/shop` | 완료 (M2-2) |
| S41 작업 종료 입력 (결과·불량유형·검사값·메모·사진 5장·시각 수정) | `/shop/finish/[logId]` | 완료 (M2-2) |
| S42 설비 비가동 등록 | `/shop` (창) | 완료 (M2-2) |
| S52 발주 목록 (자재·표준품 / 외주가공 탭, 납기 빨강·노랑, 입고 안 끝난 것만, 엑셀) | `/procurement` | 완료 (M4-1) |
| S53 발주 등록·상세 (부품·공정 연결, 금액 자동, 확정, 부분입고·입고완료, 취소) | `/procurement/new`, `/procurement/[id]` | 완료 (M4-1) |
| 발주서 인쇄(PDF) | `/procurement/[id]/print` | 완료 (M4-1) |
| 금형 조달 탭, 파트리스트 [선택 부품 발주], 공정 [외주로 전환] | `/molds/[id]` | 완료 (M4-1) |
| S60 변경이력 목록 (이번 달·불량 공정·불량 사유·미청구 합계 카드, 유형·상태·청구·기간 찾기, 엑셀) | `/changes` | 완료 (M4-2) |
| S61 변경 등록·상세 (5가지 유형, T/O 차수, 청구 대상·금액·완료, 재작업 공정 추가, 실제 시간·원가 자동, 완료 처리) | `/changes/new`, `/changes/[id]` | 완료 (M4-2) |
| 현장 '불량' 종료 → 변경이력 초안 자동 | (DB 트리거) | 완료 (M4-2) |
| S62 변경 기록 (누가·언제·무엇을 이전→이후, 기간·사람·대상 찾기, 각 상세 [변경 기록] 버튼) | `/settings/audit` | 완료 (M4-2) |
| 금형 변경이력 탭 | `/molds/[id]?tab=changes` | 완료 (M4-2) |
| S70 금형 원가 목록 (재료·외주·내부·기타, 예상 최종원가, 손익, 원가율 색, 합계행, 금액 누르면 근거, 엑셀) | `/costs` | 완료 (M4-3) |
| S71 금형 원가 상세 (4칸 요약, 원가 구성·공정별 계획 vs 실적 막대, 근거 탭, 기타 비용 추가) | `/costs/[id]` | 완료 (M4-3) |
| S72 임률 설정 (회사 기본·공정별·설비별, 적용 시작일, 변경 이력) | `/settings/rates` | 완료 (M4-3) |
| 금형 원가 탭 | `/molds/[id]?tab=cost` | 완료 (M4-3) |
| S50 설비 현황 (가동·대기·정지 색, 지금 작업·작업자, 오늘 가동률, 3초마다 자동 갱신) | `/equipment` | 완료 (M3-1) |
| S51 설비 상세 (오늘 타임라인, 일·주·월 가동률, 비가동 사유 순위, 최근 작업일보, 비가동 직접 등록, 정보 수정, 연동 코드) | `/equipment/[id]` | 완료 (M3-1) |
| S80 생산현황 모니터링 (KPI, 금형 진척 보드 색칸, 지금 작업 중, 설비 상태 줄, 3초 자동 갱신) | `/monitor` | 완료 (M3-2) |
| S90 경영 리포트 (기간 선택, KPI 8개 전기·전년 대비, 그림 5개, 요약 문장, 경고, 누르면 근거 화면, PDF A4 가로·엑셀) | `/report`, `/report/print` | 완료 (M5-2) |
| 설정: 설비 연동 API 키 발급·폐기, 연결 안내 | `/settings/api-keys` | 완료 (M3-2) |
| 설비 수신 API (수집 장치 → 가동·정지 신호) | `POST /api/v1/equipment/events` | 완료 (M3-2) |
| 설정: 현장 단말 등록·해제, 작업자 ↔ 개인 계정 연결 | `/settings/kiosk`, `/settings/workers` | 완료 (M2-2) |
| S33 공정 템플릿 | `/settings/templates` | 완료 |
| S54 거래처 | `/partners` | 완료 |
| S95 AI 검색 (상단 검색창·Ctrl+K, 예시·최근 검색, 답·AI가 쓴 조건·표, 되묻기 칩, 화면에서 열기·엑셀, 👍👎, 권한 그대로) | 상단 검색창 | 완료 (M6-1, 진짜 Claude 연결은 M6-2) |
| S101 알림 (상단 벨 목록 창, 7가지: 납기 임박·금형 지연·발주 납기 경과·작업 종료 누락·가입 승인·고객 변경요청·설비 정지 30분, 누르면 해당 화면, 모두 읽음) | 상단 벨, `/notifications` | 완료 (M7-1) |
| 설정: 전체 데이터 내려받기 (표마다 CSV, zip, 관리자만) | `/settings` | 완료 (M7-1) |
| 폰·태블릿 홈 화면 설치(앱처럼 전체 화면, 현장 단말은 바로 현장 화면), 인터넷 끊김 안내 | `/open`, `/offline` | 완료 (M7-2) |
| 새 버전 배너("새 버전이 있습니다 [새로고침]")·인터넷 끊김 배너 (사무·현장) | 모든 화면 위 | 완료 (M7-2) |
| 데모 데이터 (별도 회사 '데모금형(주)': 수주 5·금형 12·작업일보 300·발주 20·변경 15) | `supabase/seed_demo.sql` | 완료 (M7-2) |

DB: 회사(테넌트)·사람·기준정보·감사로그(M0), 수주·금형·금형금액·파트리스트·문서(M1) 테이블과 RLS. 회사 간 격리·권한·PIN 잠금·작업자 금액 숨김 테스트 포함.

## 폴더

```
apps/web/            Next.js 웹앱 (화면 + 서버 액션)
packages/core/       계산 규칙 (근무달력, 작업시간 …) + 단위 테스트
supabase/migrations/ DB 스키마·RLS (Supabase SQL Editor 에 그대로 붙여 넣어도 된다)
supabase/tests/      DB 권한 테스트 (로컬 Postgres)
scripts/local-stack/ Docker 없이 로컬에 작은 Supabase 를 띄워 끝-끝 테스트
docs/                PRD, 설치 안내, 결정 기록
```

## 명령어

```bash
pnpm install                 # 처음 한 번
pnpm --filter @mes/web dev   # 개발 서버 (apps/web/.env.local 필요)
pnpm test                    # 단위 테스트
pnpm typecheck && pnpm lint  # 타입·린트
```

### DB 권한 테스트 (로컬 Postgres 16)
```bash
PGHOST=<소켓 폴더> PGPORT=<포트> PGUSER=postgres bash supabase/tests/run-local.sh
# → "M0 RLS 테스트 통과"
```

### 끝-끝 테스트 (로컬 작은 Supabase + 실제 브라우저)
```bash
bash scripts/local-stack/up.sh          # Postgres + Auth + PostgREST + 메일 수신기, apps/web/.env.local 자동 작성
cd apps/web && pnpm build && pnpm start &
python3 scripts/local-stack/e2e_m0.py   # 가입 → 인증메일 → 회사 만들기 → 마법사 → 초대·승인 → 비밀번호 재설정
bash scripts/local-stack/reset.sh       # 다시 돌리기 전 데이터 비우기
bash scripts/local-stack/e2e_all.sh     # 16개 전부 한 번에 (빌드 → 서버 → 비우기 → e2e_m0 … e2e_m7c)
```
스크린샷은 `/tmp/mes-stack/shots/`에 남는다. PRD 11장 완료 기준별로 어떤 테스트가 확인하는지는 [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md).
작업자 하루 시범 안내: [`docs/현장_태블릿_하루_사용_안내.md`](docs/현장_태블릿_하루_사용_안내.md).
