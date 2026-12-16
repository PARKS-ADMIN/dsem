-- M6 AI 검색 기록 DB 테스트 (자기 이름으로만 기록, 👍👎 만 고침, 회사 간 격리)
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무
\set ON_ERROR_STOP 1

create temp table t9 (k text primary key, v text);
grant all on t9 to authenticated, service_role, anon;
insert into t9 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t9 select 'company_b', id::text from public.companies where name = '다른금형';

set role authenticated;
-- 작업자 C 가 질문 기록
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
declare a uuid := (select v::uuid from t9 where k = 'company_a'); b uuid := (select v::uuid from t9 where k = 'company_b'); q uuid;
begin
  insert into public.ai_queries (company_id, question, answer, row_count, latency_ms, model)
  values (a, '지연 금형', '2건입니다.', 2, 1200, 'test') returning id into q;
  insert into t9 values ('q', q);
  assert (select user_id from public.ai_queries where id = q) = '00000000-0000-0000-0000-00000000000c', '내 이름으로 기록';
  -- 👍 저장
  update public.ai_queries set feedback = 1 where id = q;
  assert (select feedback from public.ai_queries where id = q) = 1, '👍 저장';
  -- 답변은 못 고친다 (열 권한)
  begin
    update public.ai_queries set answer = '조작' where id = q;
    raise exception '답변이 고쳐짐';
  exception when insufficient_privilege then null;
  end;
  -- 지울 수 없다
  begin
    delete from public.ai_queries where id = q;
    raise exception '지워짐';
  exception when insufficient_privilege then null;
  end;
  -- 다른 사람 이름으로 못 쓴다
  begin
    insert into public.ai_queries (company_id, user_id, question) values (a, '00000000-0000-0000-0000-00000000000a', '남의 이름');
    raise exception '남의 이름으로 기록됨';
  exception when insufficient_privilege then null;
  end;
  -- 남의 회사에 못 쓴다
  begin
    insert into public.ai_queries (company_id, question) values (b, '남의 회사');
    raise exception '남의 회사에 기록됨';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 사무 D: 남의 질문은 안 보이고 👍👎 도 못 바꾼다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$
declare q uuid := (select v::uuid from t9 where k = 'q');
begin
  assert (select count(*) from public.ai_queries where id = q) = 0, '사무는 남의 질문을 못 봄';
  update public.ai_queries set feedback = -1 where id = q;
end $$;

-- 관리자 A: 회사 전체 기록을 본다 (👍 그대로)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare q uuid := (select v::uuid from t9 where k = 'q');
begin
  assert (select feedback from public.ai_queries where id = q) = 1, '관리자는 보고, 남이 바꾼 👎 는 없음';
end $$;

-- 회사 B 관리자: 안 보임
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
begin
  assert (select count(*) from public.ai_queries) = 0, '다른 회사 기록이 보임';
end $$;
reset role;
select 'm6_ai_test OK';
