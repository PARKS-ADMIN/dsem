-- M4 3부 원가·임률 DB 테스트 (기타 비용 권한·격리, 임률 저장 규칙)
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무
\set ON_ERROR_STOP 1

create temp table t7 (k text primary key, v text);
grant all on t7 to authenticated, service_role, anon;
insert into t7 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t7 select 'company_b', id::text from public.companies where name = '다른금형';

set role service_role;
do $$
declare a uuid := (select v::uuid from t7 where k = 'company_a'); v_cus uuid; v_ord uuid; v_mold uuid;
begin
  insert into public.partners (company_id, name, is_customer) values (a, 'COST고객', true) returning id into v_cus;
  insert into public.orders (company_id, order_no, customer_id, part_name, due_date) values (a, 'SO-COST-TEST', v_cus, '원가 품목', current_date + 30) returning id into v_ord;
  insert into public.molds (company_id, order_id, mold_no, name, due_date) values (a, v_ord, 'COST-TEST-1', '원가 금형', current_date + 30) returning id into v_mold;
  insert into t7 values ('mold', v_mold);
  insert into t7 select 'proc', id::text from public.processes where company_id = a order by sort limit 1;
  insert into t7 select 'proc_b', id::text from public.processes where company_id = (select v::uuid from t7 where k = 'company_b') order by sort limit 1;
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$
declare a uuid := (select v::uuid from t7 where k = 'company_a'); p uuid := (select v::uuid from t7 where k = 'proc'); n int;
begin
  -- 기타 비용
  insert into public.cost_adjustments (company_id, mold_id, category, amount, memo) values (a, (select v::uuid from t7 where k = 'mold'), 'other', 150000, '운송비');
  assert (select count(*) from public.cost_adjustments where company_id = a) = 1, '기타 비용 저장';
  begin
    insert into public.cost_adjustments (company_id, mold_id, amount, memo) values (a, (select v::uuid from t7 where k = 'mold'), 0, 'x');
    raise exception '0원이 저장됨';
  exception when check_violation then null;
  end;

  -- 임률: 공정 임률 1월부터 50,000 → 같은 값이면 저장 안 함 → 7월부터 60,000 → 7월 같은 날 다시 바꾸면 덮어씀
  assert public.set_labor_rate(a, 'process', p, 50000, '2026-01-01'), '처음 저장';
  assert not public.set_labor_rate(a, 'process', p, 50000, '2026-03-01'), '같은 값은 저장 안 함';
  assert public.set_labor_rate(a, 'process', p, 60000, '2026-07-01'), '새 값';
  assert public.set_labor_rate(a, 'process', p, 65000, '2026-07-01'), '같은 날 덮어쓰기';
  select count(*) into n from public.labor_rates where company_id = a and target_type = 'process' and target_id = p;
  assert n = 2, '이력 2줄: ' || n;
  assert (select rate_per_hour from public.labor_rates where company_id = a and target_id = p and effective_from = '2026-07-01') = 65000, '덮어쓴 값';
  assert (select rate_per_hour from public.labor_rates where company_id = a and target_id = p and effective_from = '2026-01-01') = 50000, '이전 이력 그대로';
  -- 회사 기본은 대상 없이
  begin
    perform public.set_labor_rate(a, 'company', p, 1, null);
    raise exception '회사 기본에 대상이 들어감';
  exception when invalid_parameter_value then null;
  end;
  -- 다른 회사 공정에는 못 건다
  begin
    perform public.set_labor_rate(a, 'process', (select v::uuid from t7 where k = 'proc_b'), 1, null);
    raise exception '다른 회사 공정 임률';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- 작업자는 기타 비용·임률을 못 보고, 임률을 못 바꾼다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
begin
  assert (select count(*) from public.cost_adjustments) = 0, '작업자는 기타 비용 못 봄';
  assert (select count(*) from public.labor_rates) = 0, '작업자는 임률 못 봄';
  begin
    perform public.set_labor_rate((select v::uuid from t7 where k = 'company_a'), 'company', null, 1, null);
    raise exception '작업자가 임률을 바꿈';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 다른 회사(B)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
begin
  assert (select count(*) from public.cost_adjustments where company_id = (select v::uuid from t7 where k = 'company_a')) = 0, '다른 회사 기타 비용 안 보임';
  begin
    insert into public.cost_adjustments (company_id, mold_id, amount, memo) values ((select v::uuid from t7 where k = 'company_b'), (select v::uuid from t7 where k = 'mold'), 1, 'x');
    raise exception '다른 회사 금형에 비용';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.set_labor_rate((select v::uuid from t7 where k = 'company_a'), 'company', null, 1, null);
    raise exception '다른 회사 임률';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

\echo 'm4_costs_test OK'
