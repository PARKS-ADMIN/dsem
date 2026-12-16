-- M3 설비 DB 테스트 (수신 이벤트·API 키 격리, 호출 횟수, 감사로그)
-- m2_shop_test 다음에 같은 DB 에서 실행한다.
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무
\set ON_ERROR_STOP 1

create temp table t4 (k text primary key, v text);
grant all on t4 to authenticated, service_role, anon;
insert into t4 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t4 select 'company_b', id::text from public.companies where name = '다른금형';
insert into t4 select 'eq_a', id::text from public.equipment
  where company_id = (select v::uuid from t4 where k = 'company_a') order by code limit 1;

-- 서버(서비스 키)가 이벤트와 키를 넣는다
set role service_role;
insert into public.equipment_events (company_id, equipment_id, event, occurred_at)
values ((select v::uuid from t4 where k = 'company_a'), (select v::uuid from t4 where k = 'eq_a'), 'RUN', now());
insert into public.api_keys (company_id, name, key_prefix, key_hash)
values ((select v::uuid from t4 where k = 'company_a'), '수집기', 'dsem_ab12', 'hash-a');
do $$ begin
  assert public.api_key_hit((select id from public.api_keys where key_hash = 'hash-a')) = 1, '첫 호출 수 1';
  assert public.api_key_hit((select id from public.api_keys where key_hash = 'hash-a')) = 2, '둘째 호출 수 2';
  -- 다른 회사 설비에 이벤트를 붙일 수 없다 (회사·설비 짝 외래키)
  begin
    insert into public.equipment_events (company_id, equipment_id, event, occurred_at)
    values ((select v::uuid from t4 where k = 'company_b'), (select v::uuid from t4 where k = 'eq_a'), 'RUN', now());
    raise exception '다른 회사 설비에 이벤트가 들어감';
  exception when foreign_key_violation then null;
  end;
end $$;
reset role;

set role authenticated;
-- 작업자(C)는 자기 회사 이벤트를 본다, API 키는 못 본다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.equipment_events) = 1, '작업자가 이벤트를 못 봄';
  assert (select count(*) from public.api_keys) = 0, '작업자가 API 키를 봄';
  begin
    insert into public.equipment_events (company_id, equipment_id, event, occurred_at)
    values ((select v::uuid from t4 where k = 'company_a'), (select v::uuid from t4 where k = 'eq_a'), 'STOP', now());
    raise exception '로그인 사용자가 이벤트를 직접 넣음';
  exception when insufficient_privilege then null;
  end;
end $$;
-- 사무(D)도 API 키는 못 본다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  assert (select count(*) from public.api_keys) = 0, '사무가 API 키를 봄';
end $$;
-- 다른 회사(B)는 이벤트·키 모두 못 본다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.equipment_events) = 0, '다른 회사 이벤트가 보임';
  assert (select count(*) from public.api_keys) = 0, '다른 회사 키가 보임';
end $$;
-- 관리자(A)는 키를 보고, 만들고, 폐기한다. 호출 횟수 표·함수는 못 쓴다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.api_keys) = 1, '관리자가 키를 못 봄';
  insert into public.api_keys (company_id, name, key_prefix, key_hash)
  values ((select v::uuid from t4 where k = 'company_a'), '두번째', 'dsem_cd34', 'hash-a2');
  update public.api_keys set revoked_at = now() where key_hash = 'hash-a2';
  assert (select count(*) from public.api_keys where revoked_at is not null) = 1, '폐기 실패';
  begin
    insert into public.api_keys (company_id, name, key_prefix, key_hash)
    values ((select v::uuid from t4 where k = 'company_b'), '남의 키', 'dsem_x', 'hash-x');
    raise exception '다른 회사 키를 만듦';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.api_key_usage;
    raise exception '관리자가 호출 횟수 표를 읽음';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.api_key_hit((select id from public.api_keys where key_hash = 'hash-a'));
    raise exception '로그인 사용자가 호출 횟수 함수를 부름';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 설비 상태만 바뀐 것은 감사로그에 남지 않고, 이름을 바꾸면 남는다
do $$
declare e uuid := (select v::uuid from t4 where k = 'eq_a'); n0 int; n1 int;
begin
  select count(*) into n0 from public.audit_logs where row_id = e;
  update public.equipment set status = 'running', status_changed_at = now(), status_source = 'api' where id = e;
  select count(*) into n1 from public.audit_logs where row_id = e;
  assert n1 = n0, '설비 상태 변경이 감사로그에 남음';
  update public.equipment set name = name || ' ' where id = e;
  assert (select count(*) from public.audit_logs where row_id = e) = n0 + 1, '설비 이름 변경이 감사로그에 안 남음';
  update public.equipment set name = trim(name) where id = e;
end $$;

select 'M3 설비 DB 테스트 통과' as result;
