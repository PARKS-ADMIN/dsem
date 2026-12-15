-- M2 공정·작업일보 권한·동작 테스트 (PRD 4.2, 8.5, 11장 F1·F2)
-- m0, m1 테스트 다음에 같은 DB 에서 실행한다.
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무, E = 회사 A 경영자
\set ON_ERROR_STOP 1

create temp table t2 (k text primary key, v text);
grant all on t2 to authenticated, service_role, anon;
insert into t2 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t2 select 'company_b', id::text from public.companies where name = '다른금형';
insert into t2 select 'mold_a', m.id::text from public.molds m
  where m.company_id = (select v::uuid from t2 where k = 'company_a') and m.status <> 'cancelled'
  order by m.mold_no limit 1;
insert into t2 select 'mold_b', m.id::text from public.molds m
  where m.company_id = (select v::uuid from t2 where k = 'company_b') limit 1;
insert into t2 select 'proc_a', id::text from public.processes
  where company_id = (select v::uuid from t2 where k = 'company_a') order by sort limit 1;
insert into t2 select 'proc_a2', id::text from public.processes
  where company_id = (select v::uuid from t2 where k = 'company_a') order by sort offset 1 limit 1;
insert into t2 select 'proc_b', id::text from public.processes
  where company_id = (select v::uuid from t2 where k = 'company_b') limit 1;
insert into t2 select 'equip_a', id::text from public.equipment
  where company_id = (select v::uuid from t2 where k = 'company_a') limit 1;

-- 작업자 C 계정을 작업자 명단에 연결, 계정 없는 작업자 '김철수'도 있다(M0)
update public.workers set user_id = '00000000-0000-0000-0000-00000000000c' where name = '김철수';
insert into public.workers (company_id, name) values ((select v::uuid from t2 where k = 'company_a'), '박영희');
insert into t2 select 'worker_c', id::text from public.workers where name = '김철수';
insert into t2 select 'worker_p', id::text from public.workers where name = '박영희';

-- 1) 사무(D)가 공정 3개 저장
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$
declare m uuid := (select v::uuid from t2 where k = 'mold_a');
        p1 text := (select v from t2 where k = 'proc_a'); p2 text := (select v from t2 where k = 'proc_a2');
        e text := (select v from t2 where k = 'equip_a');
begin
  assert public.save_mold_tasks(m, jsonb_build_array(
    jsonb_build_object('process_id', p1, 'planned_start', '2027-01-04', 'planned_end', '2027-01-05', 'planned_minutes', 960),
    jsonb_build_object('process_id', p2, 'equipment_id', e, 'planned_start', '2027-01-06', 'planned_end', '2027-01-06', 'planned_minutes', 480),
    jsonb_build_object('process_id', p2, 'is_outsourced', true))) = 3, '공정 3개 저장 실패';
  assert (select array_agg(seq order by seq) from public.mold_tasks where mold_id = m) = '{10,20,30}', '순서 번호 이상';
  -- 종료일 < 시작일 거부
  begin
    perform public.save_mold_tasks(m, jsonb_build_array(
      jsonb_build_object('process_id', p1, 'planned_start', '2027-01-05', 'planned_end', '2027-01-04')));
    raise exception '종료일이 시작일보다 앞인데 저장됨';
  exception when invalid_parameter_value then null;
  end;
end $$;
insert into t2 select 'task1', id::text from public.mold_tasks
  where mold_id = (select v::uuid from t2 where k = 'mold_a') and seq = 10;
insert into t2 select 'task3', id::text from public.mold_tasks
  where mold_id = (select v::uuid from t2 where k = 'mold_a') and seq = 30;

-- 2) 사무가 대리 입력(작업일보) — 같은 작업자 동시에 진행 중 2개는 안 됨
insert into public.work_logs (company_id, mold_task_id, mold_id, worker_id, started_at, source)
values ((select v::uuid from t2 where k = 'company_a'), (select v::uuid from t2 where k = 'task1'),
        (select v::uuid from t2 where k = 'mold_a'), (select v::uuid from t2 where k = 'worker_c'),
        '2027-01-04 09:00+09', 'pc');
do $$ begin
  begin
    insert into public.work_logs (company_id, mold_task_id, mold_id, worker_id, started_at)
    values ((select v::uuid from t2 where k = 'company_a'), (select v::uuid from t2 where k = 'task1'),
            (select v::uuid from t2 where k = 'mold_a'), (select v::uuid from t2 where k = 'worker_c'), now());
    raise exception '한 작업자에게 진행 중 작업이 2개 생김';
  exception when unique_violation then null;
  end;
end $$;
update public.work_logs set ended_at = '2027-01-04 18:00+09', work_minutes = 480, result = 'done'
 where worker_id = (select v::uuid from t2 where k = 'worker_c');
insert into public.work_logs (company_id, mold_task_id, mold_id, worker_id, started_at, ended_at, work_minutes)
values ((select v::uuid from t2 where k = 'company_a'), (select v::uuid from t2 where k = 'task1'),
        (select v::uuid from t2 where k = 'mold_a'), (select v::uuid from t2 where k = 'worker_p'),
        '2027-01-05 09:00+09', '2027-01-05 12:00+09', 180);

-- 3) 작업일보가 있는 공정을 표에서 빼면 '취소', 없는 공정은 삭제
do $$
declare m uuid := (select v::uuid from t2 where k = 'mold_a');
        t1 uuid := (select v::uuid from t2 where k = 'task1');
        t3 uuid := (select v::uuid from t2 where k = 'task3');
begin
  perform public.save_mold_tasks(m, (select jsonb_agg(jsonb_build_object('id', id, 'process_id', process_id, 'planned_minutes', planned_minutes))
                                     from public.mold_tasks where mold_id = m and seq = 20));
  assert (select status from public.mold_tasks where id = t1) = 'cancelled', '실적 있는 공정이 취소되지 않음';
  assert not exists (select 1 from public.mold_tasks where id = t3), '실적 없는 공정이 삭제되지 않음';
  assert (select seq from public.mold_tasks where mold_id = m and status <> 'cancelled') = 10, '남은 공정 순서 재정렬 실패';
  -- 다시 살리기
  perform public.save_mold_tasks(m, (select jsonb_agg(jsonb_build_object('id', id, 'process_id', process_id, 'status', 'waiting') order by seq)
                                     from public.mold_tasks where mold_id = m));
  assert (select count(*) from public.mold_tasks where mold_id = m and status <> 'cancelled') = 2, '취소 공정 되살리기 실패';
end $$;

-- 4) 다른 회사 공정·설비·작업자를 연결할 수 없다
do $$
declare m uuid := (select v::uuid from t2 where k = 'mold_a');
begin
  begin
    perform public.save_mold_tasks(m, jsonb_build_array(jsonb_build_object('process_id', (select v from t2 where k = 'proc_b'))));
    raise exception '다른 회사 공정이 연결됨';
  exception when foreign_key_violation then null;
  end;
end $$;

-- 5) 복제하면 공정도 복사되고 실적·날짜는 비어 있다
do $$
declare m uuid := (select v::uuid from t2 where k = 'mold_a'); n uuid;
begin
  n := public.clone_mold(m);
  assert (select count(*) from public.mold_tasks where mold_id = n) = 2, '복제 금형에 공정이 복사되지 않음';
  assert (select count(*) from public.mold_tasks where mold_id = n and (planned_start is not null or actual_minutes <> 0)) = 0,
    '복제 공정에 날짜·실적이 들어감';
  insert into t2 values ('clone', n::text);
end $$;

-- 6) 작업자 C: 공정은 보이지만 작업일보는 자기 것만, 쓰기는 안 됨
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.mold_tasks where mold_id = (select v::uuid from t2 where k = 'mold_a')) = 2, '작업자에게 공정이 안 보임';
  assert (select count(*) from public.work_logs) = 1, '작업자에게 남의 작업일보가 보임';
  assert (select count(*) from public.my_worker_ids()) = 1, '작업자 계정 연결 이상';
  update public.work_logs set note = '고침';
  assert (select count(*) from public.work_logs where note = '고침') = 0, '작업자가 작업일보를 직접 고침';
  begin
    perform public.save_mold_tasks((select v::uuid from t2 where k = 'mold_a'), '[]');
    raise exception '작업자가 공정을 저장함';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.work_logs (company_id, mold_task_id, mold_id, worker_id, started_at)
    values ((select v::uuid from t2 where k = 'company_a'), (select v::uuid from t2 where k = 'task1'),
            (select v::uuid from t2 where k = 'mold_a'), (select v::uuid from t2 where k = 'worker_c'), now());
    raise exception '작업자가 작업일보를 직접 넣음';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 7) 경영자 E: 작업일보 전부 보기, 쓰기 불가
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$ begin
  assert (select count(*) from public.work_logs) = 2, '경영자에게 작업일보가 다 안 보임';
  update public.mold_tasks set note = 'x';
  assert (select count(*) from public.mold_tasks where note = 'x') = 0, '경영자가 공정을 고침';
end $$;

-- 8) 회사 B 관리자: A 회사 공정·작업일보·비가동을 못 본다, A 금형에 공정을 못 만든다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.mold_tasks) = 0, 'B 에게 A 공정이 보임';
  assert (select count(*) from public.work_logs) = 0, 'B 에게 A 작업일보가 보임';
  begin
    perform public.save_mold_tasks((select v::uuid from t2 where k = 'mold_a'), '[]');
    raise exception 'B 가 A 금형 공정을 저장함';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.mold_tasks (company_id, mold_id, process_id)
    values ((select v::uuid from t2 where k = 'company_b'), (select v::uuid from t2 where k = 'mold_a'),
            (select v::uuid from t2 where k = 'proc_b'));
    raise exception 'B 가 A 금형에 공정을 붙임';
  exception when foreign_key_violation then null;
  end;
end $$;

-- 9) 비가동: 사무가 등록, 같은 설비에 진행 중 비가동 2개는 안 됨
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into public.downtime_events (company_id, equipment_id, reason_id)
values ((select v::uuid from t2 where k = 'company_a'), (select v::uuid from t2 where k = 'equip_a'),
        (select id from public.downtime_reasons where company_id = (select v::uuid from t2 where k = 'company_a') limit 1));
do $$ begin
  begin
    insert into public.downtime_events (company_id, equipment_id, reason_id)
    values ((select v::uuid from t2 where k = 'company_a'), (select v::uuid from t2 where k = 'equip_a'),
            (select id from public.downtime_reasons where company_id = (select v::uuid from t2 where k = 'company_a') limit 1));
    raise exception '같은 설비에 진행 중 비가동 2개';
  exception when unique_violation then null;
  end;
end $$;

-- 10) 감사로그: 공정·작업일보 변경은 남고, 계산 캐시만 바뀐 것은 안 남는다
reset role;
do $$
declare before int; m uuid := (select v::uuid from t2 where k = 'mold_a');
begin
  assert (select count(*) from public.audit_logs where table_name = 'mold_tasks') >= 3, '공정 감사로그 없음';
  assert (select count(*) from public.audit_logs where table_name = 'work_logs') >= 2, '작업일보 감사로그 없음';
  before := (select count(*) from public.audit_logs where table_name = 'molds' and row_id = m);
  update public.molds set progress_pct = 42, signal = 'yellow', metrics_date = '2027-01-04' where id = m;
  assert (select count(*) from public.audit_logs where table_name = 'molds' and row_id = m) = before,
    '계산 캐시 갱신이 감사로그를 채움';
end $$;

-- 11) 익명은 못 본다
set role anon;
do $$ begin
  begin
    perform 1 from public.work_logs;
    raise exception '익명이 작업일보를 읽음';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'M2 RLS 테스트 통과' as result;
