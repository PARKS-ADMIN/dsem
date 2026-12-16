-- M5 1부 매출·수금 DB 테스트 (배분 규칙, 권한·격리)
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무, E = 회사 A 경영자
\set ON_ERROR_STOP 1

create temp table t8 (k text primary key, v text);
grant all on t8 to authenticated, service_role, anon;
insert into t8 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t8 select 'company_b', id::text from public.companies where name = '다른금형';

set role service_role;
do $$
declare a uuid := (select v::uuid from t8 where k = 'company_a'); v_cus uuid; v_cus2 uuid; v_ord uuid; v_ord2 uuid; v_mold uuid; v_mold2 uuid;
begin
  insert into public.partners (company_id, name, is_customer) values (a, 'SALES고객', true) returning id into v_cus;
  insert into public.partners (company_id, name, is_customer) values (a, 'SALES고객2', true) returning id into v_cus2;
  insert into public.orders (company_id, order_no, customer_id, part_name, due_date, amount) values (a, 'SO-SALES-1', v_cus, '매출 품목', current_date + 30, 10000000) returning id into v_ord;
  insert into public.orders (company_id, order_no, customer_id, part_name, due_date, amount) values (a, 'SO-SALES-2', v_cus2, '다른 고객 품목', current_date + 30, 5000000) returning id into v_ord2;
  insert into public.molds (company_id, order_id, mold_no, name, due_date) values (a, v_ord, 'SALES-1', '매출 금형', current_date + 30) returning id into v_mold;
  insert into public.molds (company_id, order_id, mold_no, name, due_date) values (a, v_ord2, 'SALES-2', '다른 금형', current_date + 30) returning id into v_mold2;
  insert into t8 values ('cus', v_cus), ('cus2', v_cus2), ('ord', v_ord), ('ord2', v_ord2), ('mold', v_mold), ('mold2', v_mold2);
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$
declare a uuid := (select v::uuid from t8 where k = 'company_a'); cus uuid := (select v::uuid from t8 where k = 'cus');
        s1 uuid; s2 uuid; s3 uuid; pay uuid;
begin
  -- 매출 3건 (공급가 + 세액)
  insert into public.sales (company_id, order_id, mold_id, supply_amount, vat_amount) values (a, (select v::uuid from t8 where k = 'ord'), (select v::uuid from t8 where k = 'mold'), 1000000, 100000) returning id into s1;
  insert into public.sales (company_id, order_id, supply_amount, vat_amount) values (a, (select v::uuid from t8 where k = 'ord'), 2000000, 200000) returning id into s2;
  insert into public.sales (company_id, order_id, supply_amount, vat_amount) values (a, (select v::uuid from t8 where k = 'ord2'), 500000, 50000) returning id into s3;
  insert into t8 values ('s1', s1), ('s2', s2), ('s3', s3);

  -- 다른 수주의 금형은 매출에 못 붙인다
  begin
    insert into public.sales (company_id, order_id, mold_id, supply_amount) values (a, (select v::uuid from t8 where k = 'ord'), (select v::uuid from t8 where k = 'mold2'), 1);
    raise exception '다른 수주 금형이 붙음';
  exception when invalid_parameter_value then null;
  end;

  -- 수금 1건을 두 매출에 나눠 배분: 1,100,000 + 400,000 = 1,500,000
  pay := public.save_payment(a, jsonb_build_object('partner_id', cus, 'amount', 1500000, 'method', 'transfer',
           'allocations', jsonb_build_array(jsonb_build_object('sales_id', s1, 'amount', 1100000), jsonb_build_object('sales_id', s2, 'amount', 400000))));
  insert into t8 values ('pay', pay);
  assert (select count(*) from public.payment_allocations where payment_id = pay) = 2, '배분 2줄';

  -- 미수보다 많이 배분하면 막힌다 (s1 은 이미 다 받음) → 수금도 저장되지 않는다
  begin
    perform public.save_payment(a, jsonb_build_object('partner_id', cus, 'amount', 10,
             'allocations', jsonb_build_array(jsonb_build_object('sales_id', s1, 'amount', 10))));
    raise exception '미수보다 많이 배분됨';
  exception when invalid_parameter_value then null;
  end;
  assert (select count(*) from public.payments where company_id = a) = 1, '실패한 수금은 저장 안 됨';

  -- 수금액보다 많이 배분하면 막힌다
  begin
    perform public.save_payment(a, jsonb_build_object('partner_id', cus, 'amount', 100,
             'allocations', jsonb_build_array(jsonb_build_object('sales_id', s2, 'amount', 101))));
    raise exception '수금액보다 많이 배분됨';
  exception when invalid_parameter_value then null;
  end;

  -- 다른 고객사의 매출에는 배분할 수 없다
  begin
    perform public.save_payment(a, jsonb_build_object('partner_id', cus, 'amount', 100,
             'allocations', jsonb_build_array(jsonb_build_object('sales_id', s3, 'amount', 100))));
    raise exception '다른 고객사 매출에 배분됨';
  exception when invalid_parameter_value then null;
  end;

  -- 직접 배분 줄을 고쳐도 같은 규칙
  begin
    update public.payment_allocations set amount = amount + 1 where payment_id = pay and sales_id = s2;
    raise exception '수금액 넘게 직접 배분됨';
  exception when invalid_parameter_value then null;
  end;

  -- 수금된 매출은 취소 못 하고, 받은 돈보다 작게 못 바꾼다
  begin
    update public.sales set status = 'cancelled' where id = s1;
    raise exception '수금된 매출이 취소됨';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.sales set supply_amount = 100, vat_amount = 0 where id = s1;
    raise exception '수금보다 작게 바뀜';
  exception when invalid_parameter_value then null;
  end;
  -- 수금이 배분되지 않은 매출은 취소 가능, 취소된 매출에는 배분 불가
  update public.sales set status = 'cancelled' where id = s3;
  assert (select status from public.sales where id = s3) = 'cancelled', '취소됨';

  -- 수금을 지우면 배분도 지워지고 매출을 취소할 수 있게 된다
  delete from public.payments where id = pay;
  assert (select count(*) from public.payment_allocations where sales_id = s1) = 0, '배분도 지워짐';
  update public.sales set status = 'cancelled' where id = s1;
  update public.sales set status = 'normal' where id = s1;
  -- 다시 수금 (뒤 테스트용)
  perform public.save_payment(a, jsonb_build_object('partner_id', cus, 'amount', 500000,
           'allocations', jsonb_build_array(jsonb_build_object('sales_id', s1, 'amount', 500000))));
end $$;

-- 경영자: 보기만
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$
declare a uuid := (select v::uuid from t8 where k = 'company_a');
begin
  assert (select count(*) from public.sales where company_id = a) = 3, '경영자는 매출을 봄';
  assert (select count(*) from public.payment_allocations where company_id = a) = 1, '경영자는 배분을 봄';
  begin
    insert into public.sales (company_id, order_id, supply_amount) values (a, (select v::uuid from t8 where k = 'ord'), 1);
    raise exception '경영자가 매출 등록';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_payment(a, jsonb_build_object('partner_id', (select v::uuid from t8 where k = 'cus'), 'amount', 1));
    raise exception '경영자가 수금 등록';
  exception when insufficient_privilege then null;
  end;
  update public.sales set memo = 'x' where company_id = a;
  assert not exists (select 1 from public.sales where company_id = a and memo = 'x'), '경영자는 못 고침';
end $$;

-- 작업자: 못 봄
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
begin
  assert (select count(*) from public.sales) = 0, '작업자는 매출 못 봄';
  assert (select count(*) from public.payments) = 0, '작업자는 수금 못 봄';
end $$;

-- 다른 회사(B)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
declare b uuid := (select v::uuid from t8 where k = 'company_b');
begin
  assert (select count(*) from public.sales where company_id = (select v::uuid from t8 where k = 'company_a')) = 0, '다른 회사 매출 안 보임';
  begin
    insert into public.sales (company_id, order_id, supply_amount) values (b, (select v::uuid from t8 where k = 'ord'), 1);
    raise exception '다른 회사 수주에 매출';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.save_payment((select v::uuid from t8 where k = 'company_a'), jsonb_build_object('partner_id', (select v::uuid from t8 where k = 'cus'), 'amount', 1));
    raise exception '다른 회사 수금';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

\echo 'm5_sales_test OK'
