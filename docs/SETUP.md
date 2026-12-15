# 처음 설치하기 (개발을 몰라도 따라 할 수 있게)

순서: **① GitHub 저장소 → ② Supabase(데이터베이스·로그인) → ③ Vercel(웹 주소) → ④ 첫 가입**
걸리는 시간: 약 30~40분. 지금 단계에서는 전부 **무료 요금제**로 충분합니다(실제 운영 전에 유료로 바꿉니다).

> 화면 메뉴 이름은 서비스 업데이트로 조금 바뀔 수 있습니다. 비슷한 이름을 찾으면 됩니다.

---

## ① GitHub 저장소

1. github.com 로그인 → 오른쪽 위 **+** → **New repository**
2. 이름: `dsem`, **Private(비공개)** 선택 → **Create repository**
3. 코드 올리기는 Claude 에게 "저장소 이름은 ○○/dsem" 라고 알려 주면 대신 올립니다.

---

## ② Supabase 프로젝트

### 2-1. 프로젝트 만들기
1. supabase.com 로그인 → **New project**
2. Name: `dsem`, Database Password: 아무거나 길게(따로 적어 두기)
3. **Region: Northeast Asia (Seoul)** ← 꼭 서울
4. **Create new project** → 2~3분 기다림

### 2-2. 데이터베이스 만들기 (SQL 붙여 넣기)
1. 왼쪽 메뉴 **SQL Editor** → **New query**
2. 저장소의 `supabase/migrations/20261215000001_m0_base.sql` 파일 내용을 **전부 복사해 붙여 넣기**
3. 오른쪽 아래 **Run** → `Success. No rows returned` 가 나오면 성공
4. 왼쪽 **Table Editor** 에 `companies`, `memberships`, `equipment` 등이 보이면 끝

> 나중에 새 단계(M1, M2 …)가 나오면 `supabase/migrations/` 에 새 파일이 생깁니다. 그 파일만 같은 방법으로 순서대로 실행합니다.
>
> | 순서 | 파일 | 내용 |
> |---|---|---|
> | 1 | `20261215000001_m0_base.sql` | 회사·사용자·설정 |
> | 2 | `20261216000001_m1_orders_molds.sql` | 수주·금형·파트리스트·도면, 파일 저장소 `documents` |
> | 3 | `20261217000001_m2_tasks_worklogs.sql` | 금형별 공정, 작업일보, 비가동 |
> | 4 | `20261218000001_m2_shop.sql` | 공정 담당자, 작업 사진 저장소 `work-photos` (여러 번 실행해도 안전) |
>
> M1 파일을 실행한 뒤 왼쪽 **Storage** 메뉴에 `documents` 가 보이면 도면 올리기 준비가 끝난 것입니다.

### 2-3. 로그인 설정
**Authentication → URL Configuration**
- **Site URL**: ③에서 받을 Vercel 주소 (예: `https://dsem.vercel.app`). 아직 없으면 ③ 끝나고 다시 와서 넣기
- **Redirect URLs** 에 두 줄 추가
  - `https://dsem.vercel.app/**` (실제 Vercel 주소로)
  - `http://localhost:3000/**`

**Authentication → Emails(또는 Email Templates)** — 메일을 폰에서 열어도 가입이 되도록 링크 두 개를 바꿉니다.

> ⚠️ 2026-12 현재 Supabase 는 **메일 서비스(SMTP)를 연결해야 템플릿을 고칠 수 있습니다.** 그 전까지는 기본 메일로 둡니다(D-010). 기본 메일도 **가입한 같은 브라우저에서 링크를 열면** 정상 동작합니다. 다른 기기에서 열면 "링크를 처리하지 못했습니다"가 나오지만 확인 자체는 끝나 있으므로 로그인하면 됩니다. 메일 서비스(Resend 등)를 연결할 때 아래 템플릿으로 바꿉니다.

*Confirm signup* 템플릿 내용을 아래로 교체:
```html
<h2>DSEM 가입 확인</h2>
<p>아래 버튼을 누르면 가입이 끝납니다.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/start">가입 확인하기</a></p>
```

*Reset password* 템플릿 내용을 아래로 교체:
```html
<h2>비밀번호 재설정</h2>
<p>아래 버튼을 눌러 새 비밀번호를 정하세요.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password/new">비밀번호 재설정하기</a></p>
```

> Supabase 기본 메일 발송은 **시간당 몇 통으로 제한**됩니다. 시험 삼아 쓰기에는 충분하고, 직원이 한꺼번에 가입하기 전에는 Resend 같은 메일 서비스를 연결합니다(나중 단계).

### 2-4. 키 복사
**Project Settings → API Keys** (또는 **Data API**) 에서 세 가지를 메모장에 복사
| 이름 | 어디에 쓰나 |
|---|---|
| Project URL (`https://xxxx.supabase.co`) | `NEXT_PUBLIC_SUPABASE_URL` |
| Publishable key (`sb_publishable_...`, 예전 이름 anon) | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| Secret key (`sb_secret_...`, 예전 이름 service_role) | `SUPABASE_SECRET_KEY` — **비밀. 채팅·카톡에 붙여 넣지 말 것** |

---

## ③ Vercel (웹 주소 만들기)

1. vercel.com → GitHub 계정으로 로그인 → **Add New → Project**
2. `dsem` 저장소 **Import**
3. **Root Directory** → **Edit** → `apps/web` 선택 (중요)
4. **Environment Variables** 에 네 개 입력
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY`
   - `NEXT_PUBLIC_SITE_URL` = 배포 주소 (처음엔 비워 두고, 배포 후 주소가 나오면 넣고 다시 배포)
5. **Deploy** → 2~3분 뒤 주소가 나옵니다 (예: `https://dsem.vercel.app`)
6. 그 주소를 ②-3 의 **Site URL / Redirect URLs** 에 넣고, Vercel 의 `NEXT_PUBLIC_SITE_URL` 도 채운 뒤 **Redeploy**

> 서버 위치는 저장소의 `apps/web/vercel.json` 에 서울(`icn1`)로 정해 두었습니다.
> 이후로는 GitHub 에 코드가 올라갈 때마다 Vercel 이 자동으로 다시 배포합니다.

---

## ④ 첫 가입

1. 배포 주소 접속 → **회원가입**
2. 가입 방법 **새 회사 만들기** → 가입하기 → 메일함에서 **가입 확인하기**
3. **새 회사 만들기** → 회사명 입력 → 설정 마법사 4단계
   1. 회사 정보: 근무시간·점심시간·기본 임률
   2. 설비 등록: 실제 설비 이름과 시간당 임률
   3. 공정 템플릿: 표준시간(예시 8시간)을 실제 값으로
   4. 직원 초대: 사무실 직원은 초대코드, 현장 작업자는 이름 + PIN 4자리
4. 직원에게 초대 링크를 보내고, 가입하면 **설정 → 사용자·권한** 에서 **승인**

---

## 문제가 생기면
| 증상 | 확인할 것 |
|---|---|
| 접속하면 "Supabase 연결이 필요합니다" | Vercel 환경변수 이름·값 확인 후 Redeploy |
| 가입 메일 링크를 누르면 "링크가 만료" | ②-3 메일 템플릿 교체, Redirect URLs 에 배포 주소 추가 여부 |
| 메일이 안 옴 | 스팸함. 시간당 발송 제한일 수 있음 → 잠시 후 [인증메일 다시 보내기] |
| SQL 실행 오류 | 이미 한 번 실행했는지 확인 (같은 파일을 두 번 실행하면 "already exists" 오류) |
