-- M4 1부 조달 DB 테스트 (발주 권한·격리, 저장·확정·부분입고·입고완료·취소, 외주 공정 자동 완료, 납기 경과 알림)
-- m3_equipment_test 다음에 같은 DB 에서 실행한다.
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무
\set ON_ERROR_STOP 1

create temp table t5 (k text primary key, v text);
grant all on t5 to authenticated, service_role, anon;
insert into t5 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t5 select 'company_b', id::text from public.companies where name = '다른금형';

-- 준비: 회사 A 에 거래처·수주·금형·부품·공정 (서버 권한)
set role service_role;
do $$
declare a uuid := (select v::uuid from t5 where k = 'company_a');
        v_sup uuid; v_cus uuid; v_ord uuid; v_mold uuid; v_proc uuid; v_x uuid;
begin
  insert into public.partners (company_id, name, is_supplier, is_outsourcer) values (a, '대구열처리', true, true) returning id into v_sup;
  insert into public.partners (company_id, name, is_customer) values (a, 'M4고객', true) returning id into v_cus;
  insert into public.orders (company_id, order_no, customer_id, part_name, due_date) values (a, 'SO-M4-TEST', v_cus, 'M4 품목', current_date + 60) returning id into v_ord;
  insert into public.molds (company_id, order_id, mold_no, name, due_date) values (a, v_ord, 'M4-TEST-1', 'M4 금형', current_date + 60) returning id into v_mold;
  insert into t5 values ('sup', v_sup), ('mold', v_mold);
  insert into public.mold_parts (company_id, mold_id, name, qty, source) values (a, v_mold, '상형 소재', 1, 'buy') returning id into v_x;
  insert into t5 values ('part1', v_x);
  insert into public.mold_parts (company_id, mold_id, name, qty, source) values (a, v_mold, '가이드 포스트', 4, 'buy') returning id into v_x;
  insert into t5 values ('part2', v_x);
  select id into v_proc from public.processes where company_id = a order by sort limit 1;
  insert into public.mold_tasks (company_id, mold_id, process_id, seq, planned_minutes) values (a, v_mold, v_proc, 1, 480) returning id into v_x;
  insert into t5 values ('task', v_x);
end $$;
reset role;

set role authenticated;

-- 사무(D)가 자재 발주를 만든다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$
declare v_po uuid;
begin
  v_po := public.save_purchase_order((select v::uuid from t5 where k = 'company_a'), null,
    jsonb_build_object('type','material','supplier_id',(select v from t5 where k = 'sup'),'mold_id',(select v from t5 where k = 'mold'),
                       'order_date', current_date, 'due_date', current_date + 3),
    jsonb_build_array(
      jsonb_build_object('part_id',(select v from t5 where k = 'part1'),'description','상형 소재','spec','SKD11','qty',1,'unit_price',1234567),
      jsonb_build_object('part_id',(select v from t5 where k = 'part2'),'description','가이드 포스트','qty',4,'unit_price',25000)));
  insert into t5 values ('po1', v_po);
  assert (select supply_amount from public.purchase_orders where id = v_po) = 1334567, '공급가 합계';
  assert (select vat_amount from public.purchase_orders where id = v_po) = 133456, '세액 10% 버림';
  assert (select po_no from public.purchase_orders where id = v_po) like 'PO-%', '발주번호';
  assert (select status from public.purchase_orders where id = v_po) = 'draft', '처음은 작성';

  -- 작성 중에는 고칠 수 있다(품목 통째 교체)
  perform public.save_purchase_order((select v::uuid from t5 where k = 'company_a'), v_po,
    jsonb_build_object('type','material','supplier_id',(select v from t5 where k = 'sup'),'mold_id',(select v from t5 where k = 'mold'),
                       'order_date', current_date, 'due_date', current_date + 3),
    jsonb_build_array(
      jsonb_build_object('part_id',(select v from t5 where k = 'part1'),'description','상형 소재','qty',1,'unit_price',1000000),
      jsonb_build_object('part_id',(select v from t5 where k = 'part2'),'description','가이드 포스트','qty',4,'unit_price',25000)));
  assert (select count(*) from public.purchase_order_items where po_id = v_po) = 2, '품목 2개';
  assert (select supply_amount from public.purchase_orders where id = v_po) = 1100000, '고친 합계';

  -- 확정 → 부품 '발주'
  perform public.confirm_purchase_order(v_po);
  assert (select status from public.purchase_orders where id = v_po) = 'ordered', '확정 후 발주완료';
  assert (select status from public.mold_parts where id = (select v::uuid from t5 where k = 'part1')) = 'ordered', '부품 발주 표시';
  -- 확정 뒤에는 고칠 수 없다
  begin
    perform public.save_purchase_order((select v::uuid from t5 where k = 'company_a'), v_po,
      jsonb_build_object('type','material','supplier_id',(select v from t5 where k = 'sup')),
      jsonb_build_array(jsonb_build_object('description','x','qty',1)));
    raise exception '확정한 발주가 고쳐짐';
  exception when invalid_parameter_value then null;
  end;

  -- 부분 입고 → 부분입고, 넘치게 입고하면 막힘, 나머지 입고 → 입고완료
  perform public.receive_purchase_order(v_po, current_date,
    (select jsonb_agg(jsonb_build_object('id', id, 'qty', case when sort = 1 then 1 else 2 end)) from public.purchase_order_items where po_id = v_po));
  assert (select status from public.purchase_orders where id = v_po) = 'partial', '부분입고';
  assert (select status from public.mold_parts where id = (select v::uuid from t5 where k = 'part1')) = 'received', '다 받은 부품은 입고';
  assert (select status from public.mold_parts where id = (select v::uuid from t5 where k = 'part2')) = 'ordered', '덜 받은 부품은 그대로';
  begin
    perform public.receive_purchase_order(v_po, current_date,
      (select jsonb_agg(jsonb_build_object('id', id, 'qty', 3)) from public.purchase_order_items where po_id = v_po and sort = 2));
    raise exception '남은 수량보다 많이 입고됨';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.cancel_purchase_order(v_po);
    raise exception '입고된 발주가 취소됨';
  exception when invalid_parameter_value then null;
  end;
  perform public.receive_purchase_order(v_po, current_date,
    (select jsonb_agg(jsonb_build_object('id', id, 'qty', 2)) from public.purchase_order_items where po_id = v_po and sort = 2));
  assert (select status from public.purchase_orders where id = v_po) = 'received', '입고완료';
  assert (select received_qty from public.purchase_order_items where po_id = v_po and sort = 2) = 4, '누적 입고 수량';

  -- 외주가공 발주: 공정 연결 → 확정하면 공정 '외주', 입고완료하면 공정 '완료'
  v_po := public.save_purchase_order((select v::uuid from t5 where k = 'company_a'), null,
    jsonb_build_object('type','outsourcing','supplier_id',(select v from t5 where k = 'sup'),'mold_id',(select v from t5 where k = 'mold'),
                       'due_date', current_date - 1, 'order_date', current_date - 5),
    jsonb_build_array(jsonb_build_object('task_id',(select v from t5 where k = 'task'),'description','열처리','qty',1,'unit_price',300000)));
  insert into t5 values ('po2', v_po);
  perform public.confirm_purchase_order(v_po);
  assert (select is_outsourced from public.mold_tasks where id = (select v::uuid from t5 where k = 'task')), '공정이 외주로 바뀜';

  -- 자재 발주에는 공정을 연결할 수 없다
  begin
    perform public.save_purchase_order((select v::uuid from t5 where k = 'company_a'), null,
      jsonb_build_object('type','material','supplier_id',(select v from t5 where k = 'sup')),
      jsonb_build_array(jsonb_build_object('task_id',(select v from t5 where k = 'task'),'description','x','qty',1)));
    raise exception '자재 발주에 공정이 연결됨';
  exception when invalid_parameter_value then null;
  end;

  -- 작성 중 발주 취소
  v_po := public.save_purchase_order((select v::uuid from t5 where k = 'company_a'), null,
    jsonb_build_object('type','standard_part','supplier_id',(select v from t5 where k = 'sup')),
    jsonb_build_array(jsonb_build_object('description','볼트','qty',10,'unit_price',100)));
  perform public.cancel_purchase_order(v_po);
  assert (select status from public.purchase_orders where id = v_po) = 'cancelled', '취소';
end $$;

-- 작업자(C)는 발주를 못 보고 못 만든다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.purchase_orders) = 0, '작업자가 발주를 봄';
  assert (select count(*) from public.purchase_order_items) = 0, '작업자가 발주 품목을 봄';
  begin
    perform public.save_purchase_order((select v::uuid from t5 where k = 'company_a'), null,
      jsonb_build_object('type','material','supplier_id',(select v from t5 where k = 'sup')),
      jsonb_build_array(jsonb_build_object('description','x','qty',1)));
    raise exception '작업자가 발주를 만듦';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 다른 회사(B)는 못 보고, A 의 발주를 확정·취소할 수 없다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.purchase_orders) = 0, '다른 회사 발주가 보임';
  begin
    perform public.cancel_purchase_order((select v::uuid from t5 where k = 'po2'));
    raise exception '다른 회사 발주를 취소함';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_purchase_order((select v::uuid from t5 where k = 'company_b'), null,
      jsonb_build_object('type','material','supplier_id',(select v from t5 where k = 'sup')),
      jsonb_build_array(jsonb_build_object('description','x','qty',1)));
    raise exception '다른 회사 거래처로 발주가 만들어짐';
  exception when foreign_key_violation then null;
  end;
end $$;

-- 관리자(A): 외주 발주 입고완료 → 공정 완료. 알림 함수는 못 부른다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare v_molds uuid[];
begin
  assert (select count(*) from public.purchase_orders) = 3, '관리자가 발주 3건을 봄';
  begin
    perform public.notify_overdue_purchase_orders((select v::uuid from t5 where k = 'company_a'));
    raise exception '로그인 사용자가 알림 함수를 부름';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 서버: 납기 지난 발주 알림은 한 번만 (관리자·사무에게)
set role service_role;
do $$ begin
  assert public.notify_overdue_purchase_orders((select v::uuid from t5 where k = 'company_a')) = 1, '납기 지난 외주 발주 1건 알림';
  assert public.notify_overdue_purchase_orders((select v::uuid from t5 where k = 'company_a')) = 0, '두 번째는 알리지 않음';
  assert (select count(*) from public.notifications where type = 'po_overdue') >= 2, '관리자·사무에게 알림';
  assert not exists (select 1 from public.notifications where type = 'po_overdue' and user_id = '00000000-0000-0000-0000-00000000000c'), '작업자에게는 안 감';
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare v_molds uuid[];
begin
  v_molds := public.receive_purchase_order((select v::uuid from t5 where k = 'po2'), current_date,
    (select jsonb_agg(jsonb_build_object('id', id, 'qty', 1)) from public.purchase_order_items where po_id = (select v::uuid from t5 where k = 'po2')));
  assert v_molds = array[(select v::uuid from t5 where k = 'mold')], '완료된 공정의 금형을 돌려줌';
  assert (select status from public.mold_tasks where id = (select v::uuid from t5 where k = 'task')) = 'done', '외주 공정 완료';
  assert (select actual_end is not null from public.mold_tasks where id = (select v::uuid from t5 where k = 'task')), '실적 종료일';
  -- 감사로그가 남는다
  assert (select count(*) from public.audit_logs where table_name = 'purchase_orders') >= 3, '발주 감사로그';
end $$;
reset role;

select 'M4 조달 DB 테스트 통과';
