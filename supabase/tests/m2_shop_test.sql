-- M2 2부 현장 화면 관련 DB 테스트 (담당 작업자 저장, 단말·PIN 테이블 격리)
-- m2_rls_test 다음에 같은 DB 에서 실행한다.
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무
\set ON_ERROR_STOP 1

create temp table t3 (k text primary key, v text);
grant all on t3 to authenticated, service_role, anon;
insert into t3 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t3 select 'company_b', id::text from public.companies where name = '다른금형';
insert into t3 select 'mold_a', m.id::text from public.molds m
  where m.company_id = (select v::uuid from t3 where k = 'company_a') and m.status <> 'cancelled'
  order by m.mold_no limit 1;
insert into t3 select 'proc_a', id::text from public.processes
  where company_id = (select v::uuid from t3 where k = 'company_a') order by sort limit 1;
insert into t3 select 'worker_p', id::text from public.workers where name = '박영희';
insert into public.workers (company_id, name) values ((select v::uuid from t3 where k = 'company_b'), '남의작업자');
insert into t3 select 'worker_b', id::text from public.workers where name = '남의작업자';

-- 1) 사무(D)가 공정에 담당 작업자를 넣고, 키가 없으면 그대로, 빈칸이면 지운다
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$
declare m uuid := (select v::uuid from t3 where k = 'mold_a');
        p text := (select v from t3 where k = 'proc_a');
        wp text := (select v from t3 where k = 'worker_p');
        tid uuid;
begin
  perform public.save_mold_tasks(m, jsonb_build_array(
    jsonb_build_object('process_id', p, 'assignee_worker_id', wp)));
  select id into tid from public.mold_tasks where mold_id = m and status <> 'cancelled' order by seq limit 1;
  assert (select assignee_worker_id::text from public.mold_tasks where id = tid) = wp, '담당 저장 실패';

  perform public.save_mold_tasks(m, jsonb_build_array(jsonb_build_object('id', tid, 'process_id', p)));
  assert (select assignee_worker_id::text from public.mold_tasks where id = tid) = wp, '키가 없는데 담당이 지워짐';

  perform public.save_mold_tasks(m, jsonb_build_array(jsonb_build_object('id', tid, 'process_id', p, 'assignee_worker_id', '')));
  assert (select assignee_worker_id from public.mold_tasks where id = tid) is null, '빈칸인데 담당이 남음';

  -- 다른 회사 작업자는 담당으로 넣을 수 없다
  begin
    perform public.save_mold_tasks(m, jsonb_build_array(
      jsonb_build_object('id', tid, 'process_id', p, 'assignee_worker_id', (select v from t3 where k = 'worker_b'))));
    raise exception '다른 회사 작업자가 담당으로 저장됨';
  exception when foreign_key_violation then null;
  end;
end $$;

-- 2) 현장 단말 목록: 관리자(A)만 보고 만든다. 사무(D)·작업자(C)·다른 회사(B)는 못 본다
reset role;
insert into public.kiosk_devices (company_id, name, token_hash)
values ((select v::uuid from t3 where k = 'company_a'), '1공장 태블릿', 'hash-test-1');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.kiosk_devices) = 1, '관리자가 단말을 못 봄';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  assert (select count(*) from public.kiosk_devices) = 0, '사무가 단말 목록을 봄';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.kiosk_devices) = 0, '작업자가 단말 목록을 봄';
  begin
    insert into public.kiosk_devices (company_id, name, token_hash)
    values ((select v::uuid from t3 where k = 'company_a'), '몰래', 'hash-x');
    raise exception '작업자가 단말을 등록함';
  exception when insufficient_privilege then null;
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.kiosk_devices) = 0, '다른 회사가 단말을 봄';
end $$;

-- 3) PIN 해시는 누구도 직접 못 읽고, PIN 확인 함수는 로그인 사용자가 부를 수 없다(서버 전용)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  begin
    perform 1 from public.worker_pins;
    raise exception '관리자가 PIN 해시를 읽음';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.verify_worker_pin((select v::uuid from t3 where k = 'company_a'),
                                     (select v::uuid from t3 where k = 'worker_p'), '1234');
    raise exception '로그인 사용자가 PIN 확인 함수를 부름';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'M2 현장 화면 DB 테스트 통과' as result;
