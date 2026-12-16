-- ============================================================
-- M6 AI 자연어 검색 기록 (PRD F10-5, 8.2 ai_queries, 9.1-7)
-- 질문·도구 호출·답변·걸린 시간·👍👎 를 남긴다. AI 는 데이터를 쓰지 않는다 — 이 표는 서버가 기록만 한다.
-- 이 파일은 M5 파일(20261224000001_m5_sales.sql) 다음에 실행한다. 두 번 실행해도 괜찮다.
-- ============================================================

create table if not exists public.ai_queries (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  question    text not null check (char_length(question) between 1 and 500),
  tool_calls  jsonb not null default '[]'::jsonb,
  answer      text,
  row_count   int,
  latency_ms  int,
  model       text,
  mode        text not null default 'ai' check (mode in ('ai','fallback','denied','clarify','error')),
  feedback    smallint check (feedback in (1, -1)),
  created_at  timestamptz not null default now()
);
create index if not exists ai_queries_user_idx on public.ai_queries (company_id, user_id, created_at desc);

alter table public.ai_queries enable row level security;
-- 보기: 내 질문, 관리자는 회사 전체
drop policy if exists ai_queries_select on public.ai_queries;
create policy ai_queries_select on public.ai_queries for select to authenticated
  using (user_id = auth.uid() and public.my_role(company_id) is not null
         or public.has_role(company_id, array['admin']::member_role[]));
-- 쓰기: 회사 사람이 자기 이름으로만
drop policy if exists ai_queries_insert on public.ai_queries;
create policy ai_queries_insert on public.ai_queries for insert to authenticated
  with check (user_id = auth.uid() and public.my_role(company_id) is not null);
-- 고치기: 자기 질문의 👍👎 만 (열 권한으로 제한)
drop policy if exists ai_queries_update on public.ai_queries;
create policy ai_queries_update on public.ai_queries for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.ai_queries from authenticated;
grant select, insert on public.ai_queries to authenticated;
grant update (feedback) on public.ai_queries to authenticated;
grant all on public.ai_queries to service_role;
