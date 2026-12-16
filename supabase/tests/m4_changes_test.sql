-- M4 2부 변경이력 DB 테스트 (권한·격리, 저장·번호, T/O 차수, 청구, 재작업 공정 연결, 불량 → 변경 초안 자동, 납기 변경 감사로그)
-- m3_equipment_test 다음에 같은 DB 에서 실행한다 (m4_procurement_test 와는 서로 독립).
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무
\set ON_ERROR_STOP 1

create temp table t6 (k text primary key, v text);
grant all on t6 to authenticated, service_role, anon;
insert into t6 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t6 select 'company_b', id::text from public.companies where name = '다른금형';

-- 준비: 회사 A 에 수주·금형·공정·작업자 (서버 권한)
set role service_role;
do $$
declare a uuid := (select v::uuid from t6 where k = 'company_a');
        v_cus uuid; v_ord uuid; v_mold uuid; v_proc uuid; v_x uuid;
begin
  insert into public.partners (company_id, name, is_customer) values (a, 'CH고객', true) returning id into v_cus;
  insert into public.orders (company_id, order_no, customer_id, part_name, due_date) values (a, 'SO-CH-TEST', v_cus, 'CH 품목', '2026-12-20') returning id into v_ord;
  insert into public.molds (company_id, order_id, mold_no, name, due_date) values (a, v_ord, 'CH-TEST-1', 'CH 금형', '2026-12-20') returning id into v_mold;
  insert into t6 values ('mold', v_mold);
  select id into v_proc from public.processes where company_id = a order by sort limit 1;
  insert into t6 values ('proc', v_proc);
  insert into public.mold_tasks (company_id, mold_id, process_id, seq, planned_minutes) values (a, v_mold, v_proc, 10, 480) returning id into v_x;
  insert into t6 values ('task', v_x);
  insert into public.workers (company_id, name) values (a, 'CH작업자') returning id into v_x;
  insert into t6 values ('worker', v_x);
  insert into t6 select 'defect', id::text from public.defect_types where company_id = a order by sort limit 1;
end $$;
reset role;

set role authenticated;

-- 사무(D)가 고객요청 변경을 등록한다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$
declare a uuid := (select v::uuid from t6 where k = 'company_a'); v_id uuid;
begin
  v_id := public.save_change_record(a, null, jsonb_build_object(
    'mold_id', (select v from t6 where k = 'mold'), 'type', 'customer_request', 'title', '제품 형상 변경 R2',
    'requester', 'customer', 'revision', 'R2', 'est_minutes', 600, 'est_cost', 500000,
    'billable', true, 'bill_amount', 1200000, 'tryout_round', 3));
  insert into t6 values ('ch1', v_id);
  assert (select change_no from public.change_records where id = v_id) like 'CH-%', '변경번호 CH-';
  assert (select tryout_round from public.change_records where id = v_id) is null, 'T/O 지적이 아니면 차수는 비움';
  assert (select billable and bill_amount = 1200000 and not billed from public.change_records where id = v_id), '청구 대상·금액';
  assert (select status from public.change_records where id = v_id) = 'open', '처음은 접수';

  -- T/O 지적은 차수가 꼭 있어야 한다
  begin
    perform public.save_change_record(a, null, jsonb_build_object('mold_id', (select v from t6 where k = 'mold'), 'type', 'tryout_issue', 'title', 'T/O 버 발생'));
    raise exception '차수 없는 T/O 지적이 저장됨';
  exception when invalid_parameter_value then null;
  end;
  v_id := public.save_change_record(a, null, jsonb_build_object('mold_id', (select v from t6 where k = 'mold'), 'type', 'tryout_issue', 'title', 'T/O 버 발생', 'tryout_round', 2));
  assert (select tryout_round from public.change_records where id = v_id) = 2, 'T/O 차수 저장';

  -- 재작업 공정 추가 → 금형 공정 맨 뒤, 변경과 연결, 변경은 처리중
  v_id := public.add_rework_task((select v::uuid from t6 where k = 'ch1'), (select v::uuid from t6 where k = 'proc'), 240);
  insert into t6 values ('rework', v_id);
  assert (select change_record_id from public.mold_tasks where id = v_id) = (select v::uuid from t6 where k = 'ch1'), '재작업 공정 연결';
  assert (select seq from public.mold_tasks where id = v_id) = 20, '맨 뒤 순서';
  assert (select status from public.change_records where id = (select v::uuid from t6 where k = 'ch1')) = 'in_progress', '처리중으로';

  -- 청구 완료 → 청구일 자동, 완료 처리 → 완료 시각
  perform public.save_change_record(a, (select v::uuid from t6 where k = 'ch1'), jsonb_build_object(
    'mold_id', (select v from t6 where k = 'mold'), 'type', 'customer_request', 'title', '제품 형상 변경 R2',
    'requester', 'customer', 'billable', true, 'bill_amount', 1200000, 'billed', true, 'status', 'done'));
  assert (select billed_on is not null and done_at is not null from public.change_records where id = (select v::uuid from t6 where k = 'ch1')), '청구일·완료시각';
  -- 완료된 변경에는 공정 추가 불가
  begin
    perform public.add_rework_task((select v::uuid from t6 where k = 'ch1'), (select v::uuid from t6 where k = 'proc'), 60);
    raise exception '완료된 변경에 공정 추가됨';
  exception when invalid_parameter_value then null;
  end;
  -- 청구 대상이 아니면 청구 완료도 될 수 없다
  perform public.save_change_record(a, (select v::uuid from t6 where k = 'ch1'), jsonb_build_object(
    'mold_id', (select v from t6 where k = 'mold'), 'type', 'customer_request', 'title', '제품 형상 변경 R2', 'billable', false, 'billed', true, 'status', 'done'));
  assert (select not billed and bill_amount is null and billed_on is null from public.change_records where id = (select v::uuid from t6 where k = 'ch1')), '청구 대상 해제';
end $$;

-- 경영자(executive)가 없으므로 작업자(C)로 확인: 작업자는 변경이력을 못 보고 못 쓴다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
begin
  assert (select count(*) from public.change_records) = 0, '작업자는 변경이력을 못 봄';
  begin
    perform public.save_change_record((select v::uuid from t6 where k = 'company_a'), null,
      jsonb_build_object('mold_id', (select v from t6 where k = 'mold'), 'type', 'other', 'title', 'x'));
    raise exception '작업자가 변경을 저장함';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 다른 회사(B)는 회사 A 변경을 못 보고, A 금형으로 저장도 못 한다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
begin
  assert (select count(*) from public.change_records where company_id = (select v::uuid from t6 where k = 'company_a')) = 0, '다른 회사 변경 안 보임';
  begin
    perform public.save_change_record((select v::uuid from t6 where k = 'company_a'), null,
      jsonb_build_object('mold_id', (select v from t6 where k = 'mold'), 'type', 'other', 'title', 'x'));
    raise exception '다른 회사가 저장함';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_change_record((select v::uuid from t6 where k = 'company_b'), null,
      jsonb_build_object('mold_id', (select v from t6 where k = 'mold'), 'type', 'other', 'title', 'x'));
    raise exception '다른 회사 금형으로 변경이 만들어짐';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.add_rework_task((select v::uuid from t6 where k = 'ch1'), (select v::uuid from t6 where k = 'proc'), 60);
    raise exception '다른 회사가 공정 추가함';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 현장(서비스 키)에서 '불량'으로 끝내면 변경 초안이 하나 생긴다. 다시 저장해도 하나뿐
set role service_role;
set request.jwt.claim.sub = '';
set request.jwt.claim.role = 'service_role';
do $$
declare a uuid := (select v::uuid from t6 where k = 'company_a'); v_log uuid; v_ch public.change_records;
begin
  insert into public.work_logs (company_id, mold_task_id, mold_id, worker_id, started_at, source)
  values (a, (select v::uuid from t6 where k = 'task'), (select v::uuid from t6 where k = 'mold'), (select v::uuid from t6 where k = 'worker'),
          now() - interval '2 hours', 'shop') returning id into v_log;
  assert not exists (select 1 from public.change_records where source_work_log_id = v_log), '진행 중에는 없음';
  update public.work_logs set ended_at = now(), work_minutes = 120, result = 'defect',
         defect_type_id = (select v::uuid from t6 where k = 'defect'), note = '치수 0.05 초과' where id = v_log;
  select * into v_ch from public.change_records where source_work_log_id = v_log;
  assert found, '불량 → 변경 초안';
  assert v_ch.type = 'defect' and v_ch.status = 'open' and v_ch.change_no like 'CH-%', '불량 유형·접수';
  assert v_ch.task_id = (select v::uuid from t6 where k = 'task') and v_ch.defect_type_id = (select v::uuid from t6 where k = 'defect'), '공정·불량 사유 연결';
  assert v_ch.description like '%CH작업자%' and v_ch.description like '%치수 0.05 초과%', '작업자·메모';
  update public.work_logs set note = '고침' where id = v_log;
  update public.work_logs set result = 'done' where id = v_log;
  update public.work_logs set result = 'defect' where id = v_log;
  assert (select count(*) from public.change_records where source_work_log_id = v_log) = 1, '한 작업일보에 하나만';
end $$;
reset role;
set request.jwt.claim.role = '';

-- ★ 금형 납기를 바꾸면 '누가, 언제, 12/20 → 12/24' 가 변경 기록에 남는다 (PRD F6)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.molds set due_date = '2026-12-24' where id = (select v::uuid from t6 where k = 'mold');
do $$
declare r public.audit_logs;
begin
  select * into r from public.audit_logs
   where table_name = 'molds' and row_id = (select v::uuid from t6 where k = 'mold') and action = 'update'
   order by id desc limit 1;
  assert found, '납기 변경 기록';
  assert r.user_id = '00000000-0000-0000-0000-00000000000a', '누가';
  assert r.at is not null, '언제';
  assert r.changed_fields -> 'due_date' = '["2026-12-20", "2026-12-24"]'::jsonb, '12/20 → 12/24';
end $$;
-- 변경이력 자체의 수정도 기록된다
do $$
begin
  assert exists (select 1 from public.audit_logs where table_name = 'change_records' and row_id = (select v::uuid from t6 where k = 'ch1') and action = 'update'), '변경이력 수정 기록';
end $$;
reset role;

-- 재작업 공정을 지우면 연결만 끊기고, 변경을 지우면 공정 연결이 풀린다
set role service_role;
delete from public.change_records where id = (select v::uuid from t6 where k = 'ch1');
do $$ begin
  assert (select change_record_id from public.mold_tasks where id = (select v::uuid from t6 where k = 'rework')) is null, '변경 삭제 → 공정 연결 해제';
end $$;
reset role;

\echo 'm4_changes_test OK'
