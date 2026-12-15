-- M1 수주·금형 권한·동작 테스트 (PRD 4.2, 11장 F1·F4 등록 기준)
-- m0_rls_test.sql 다음에 같은 DB 에서 실행한다 (사용자 A·B·C·D 와 회사 A·B 가 있어야 함)
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무, E = 회사 A 경영자(여기서 추가)
\set ON_ERROR_STOP 1

create temp table t1 (k text primary key, v text);
grant all on t1 to authenticated, service_role, anon;
insert into t1 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t1 select 'company_b', id::text from public.companies where name = '다른금형';

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000e', 'e@test.kr', '{"name":"임원E"}');
insert into public.memberships (company_id, user_id, role, status)
values ((select v::uuid from t1 where k = 'company_a'), '00000000-0000-0000-0000-00000000000e', 'executive', 'active');

-- 1) 사무(D)가 수주 + 금형 4개를 한 번에 등록
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into t1 select 'partner_a', id::text from public.partners where name = '현대모비스';
insert into t1 values ('order_a', public.save_order(
  (select v::uuid from t1 where k = 'company_a'), null,
  jsonb_build_object('customer_id', (select v from t1 where k = 'partner_a'), 'project_name', 'NE1',
                     'part_no', '64311-AA000', 'part_name', 'FRT DOOR INNER', 'due_date', '2027-03-31',
                     'amount', 100000000),
  '[{"op_no":"op10","die_type":"draw","amount":40000000},
    {"op_no":"OP20","die_type":"trim_pierce","amount":25000000},
    {"op_no":"OP30","die_type":"flange_bend","amount":20000000},
    {"op_no":"OP40","die_type":"restrike","amount":10000000}]'::jsonb)::text);

do $$
declare o uuid := (select v::uuid from t1 where k = 'order_a');
begin
  assert (select order_no from public.orders where id = o) like 'SO-____-___', '수주번호 형식 이상';
  assert (select count(*) from public.molds where order_id = o) = 4, '금형 4개가 아님';
  assert (select min(mold_no) from public.molds where order_id = o) like 'DS-____-001', '금형번호 형식 이상';
  assert (select op_no from public.molds where order_id = o and die_type = 'draw') = 'OP10', 'OP 번호 대문자 변환 실패';
  assert (select name from public.molds where order_id = o limit 1) = 'FRT DOOR INNER', '금형 이름 기본값(품명) 실패';
  assert (select sum(f.contract_amount) from public.mold_finance f join public.molds m on m.id = f.mold_id
          where m.order_id = o) = 95000000, '금형별 금액 배분 저장 실패';
  assert (select due_date from public.molds where order_id = o limit 1) = '2027-03-31', '금형 납기 기본값 실패';
end $$;
insert into t1 select 'mold_a', id::text from public.molds
  where order_id = (select v::uuid from t1 where k = 'order_a') and op_no = 'OP10';

-- 2) 수주 수정: 납기 변경 → 금형 납기도 따라감, 표에서 뺀 금형은 '취소'
select public.save_order(
  (select v::uuid from t1 where k = 'company_a'), (select v::uuid from t1 where k = 'order_a'),
  jsonb_build_object('customer_id', (select v from t1 where k = 'partner_a'), 'part_name', 'FRT DOOR INNER',
                     'due_date', '2027-04-15', 'amount', 100000000),
  (select jsonb_agg(jsonb_build_object('id', id, 'op_no', op_no, 'die_type', die_type, 'amount', 25000000))
   from public.molds where order_id = (select v::uuid from t1 where k = 'order_a') and op_no <> 'OP40'));
do $$
declare o uuid := (select v::uuid from t1 where k = 'order_a');
begin
  assert (select count(*) from public.molds where order_id = o and status = 'cancelled') = 1, '뺀 금형이 취소되지 않음';
  assert (select count(*) from public.molds where order_id = o and status <> 'cancelled' and due_date = '2027-04-15') = 3,
    '수주 납기 변경이 금형에 반영되지 않음';
  assert (select count(*) from public.molds where order_id = o) = 4, '금형이 삭제됨(취소여야 함)';
end $$;

-- 3) 파트리스트 30행 한 번에 저장 → 일부 수정·삭제
select public.save_mold_parts((select v::uuid from t1 where k = 'mold_a'),
  (select jsonb_agg(jsonb_build_object('part_no', 'P-' || g, 'name', '부품' || g, 'material', 'SKD11',
                                       'qty', g % 3 + 1, 'source', case when g % 5 = 0 then 'buy' else 'make' end))
   from generate_series(1, 30) g));
do $$ begin
  assert (select count(*) from public.mold_parts where mold_id = (select v::uuid from t1 where k = 'mold_a')) = 30,
    '파트 30행 저장 실패';
  assert (select count(*) from public.mold_parts where mold_id = (select v::uuid from t1 where k = 'mold_a') and source = 'buy') = 6,
    '파트 구분 저장 실패';
end $$;
select public.save_mold_parts((select v::uuid from t1 where k = 'mold_a'),
  (select jsonb_agg(jsonb_build_object('id', id, 'part_no', part_no, 'name', name || '-수정', 'qty', qty))
   from (select * from public.mold_parts where mold_id = (select v::uuid from t1 where k = 'mold_a') order by sort limit 10) x));
do $$ begin
  assert (select count(*) from public.mold_parts where mold_id = (select v::uuid from t1 where k = 'mold_a')) = 10,
    '빠진 파트 행 삭제 실패';
  assert (select count(*) from public.mold_parts where mold_id = (select v::uuid from t1 where k = 'mold_a') and name like '%-수정') = 10,
    '파트 수정 실패';
end $$;

-- 4) 문서 기록 + 리비전
insert into public.documents (company_id, mold_id, file_name, storage_path, size_bytes)
values ((select v::uuid from t1 where k = 'company_a'), (select v::uuid from t1 where k = 'mold_a'), 'OP10_3D.stp',
        (select v from t1 where k = 'company_a') || '/' || (select v from t1 where k = 'mold_a') || '/a-OP10_3D.stp', 1000);
do $$ begin
  -- 다른 회사 폴더 경로로는 기록 못 함
  begin
    insert into public.documents (company_id, mold_id, file_name, storage_path)
    values ((select v::uuid from t1 where k = 'company_a'), (select v::uuid from t1 where k = 'mold_a'), 'x.pdf',
            (select v from t1 where k = 'company_b') || '/x.pdf');
    raise exception '다른 회사 경로로 문서 기록됨';
  exception when check_violation then null;
  end;
end $$;

-- 5) 금형 복제: 파트리스트는 복사, 금액은 0, 도면은 복사 안 함
update public.mold_finance set target_cost = 30000000 where mold_id = (select v::uuid from t1 where k = 'mold_a');
insert into t1 values ('mold_clone', public.clone_mold((select v::uuid from t1 where k = 'mold_a'))::text);
do $$
declare c uuid := (select v::uuid from t1 where k = 'mold_clone'); s uuid := (select v::uuid from t1 where k = 'mold_a');
begin
  assert (select cloned_from from public.molds where id = c) = s, '복제 원본 기록 실패';
  assert (select count(*) from public.mold_parts where mold_id = c) = 10, '파트리스트 복사 실패';
  assert (select contract_amount from public.mold_finance where mold_id = c) = 0, '복제 금형에 금액이 복사됨';
  assert (select target_cost from public.mold_finance where mold_id = c) = 30000000, '목표원가 복사 실패';
  assert (select count(*) from public.documents where mold_id = c) = 0, '도면이 복사됨';
  assert (select mold_no from public.molds where id = c) <> (select mold_no from public.molds where id = s), '복제 금형 번호 중복';
  assert (select status from public.molds where id = c) = 'waiting', '복제 금형 상태가 대기가 아님';
end $$;

-- 6) 공정 템플릿 편집·복제 (S33)
do $$
declare
  ca uuid := (select v::uuid from t1 where k = 'company_a');
  tp uuid := (select id from public.process_templates where company_id = ca and name = '드로우 금형');
  p1 uuid := (select id from public.processes where company_id = ca and code = 'P01');
  p5 uuid := (select id from public.processes where company_id = ca and code = 'P05');
  newtp uuid;
begin
  newtp := public.copy_template(tp, '드로우 금형(대형)');
  assert (select count(*) from public.process_template_steps where template_id = newtp) = 12, '템플릿 복제 단계 수 이상';
  perform public.save_template(newtp, '드로우 금형(대형)', 'draw',
    jsonb_build_array(
      jsonb_build_object('process_id', p5, 'std_minutes', 960, 'gap_days', 1, 'default_equipment_type', 'mct'),
      jsonb_build_object('process_id', p1, 'std_minutes', 240)));
  assert (select count(*) from public.process_template_steps where template_id = newtp) = 2, '템플릿 단계 저장 실패';
  assert (select process_id from public.process_template_steps where template_id = newtp order by seq limit 1) = p5,
    '템플릿 단계 순서 저장 실패';
  assert (select count(*) from public.process_template_steps where template_id = tp) = 12, '원본 템플릿이 바뀜';
end $$;

-- 7) 작업자(C): 금형·파트·문서는 보이고, 수주·금액은 안 보이며, 쓰기는 막힘
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
declare m uuid := (select v::uuid from t1 where k = 'mold_a'); ca uuid := (select v::uuid from t1 where k = 'company_a');
begin
  assert (select count(*) from public.molds where id = m) = 1, '작업자가 금형을 못 봄';
  assert (select count(*) from public.mold_parts where mold_id = m) = 10, '작업자가 파트리스트를 못 봄';
  assert (select count(*) from public.documents where mold_id = m) = 1, '작업자가 도면 목록을 못 봄';
  assert (select count(*) from public.orders) = 0, '작업자가 수주를 봄';
  assert (select count(*) from public.mold_finance) = 0, '작업자가 금형 금액을 봄';
  update public.molds set name = '해킹' where id = m;
  assert (select name from public.molds where id = m) <> '해킹', '작업자가 금형을 수정함';
  begin
    perform public.save_mold_parts(m, '[]'::jsonb);
    raise exception '작업자가 파트리스트를 지움';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.clone_mold(m);
    raise exception '작업자가 금형을 복제함';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_order(ca, null, '{"customer_id":"00000000-0000-0000-0000-000000000000","part_name":"x","due_date":"2027-01-01"}', '[]');
    raise exception '작업자가 수주를 등록함';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.documents (company_id, mold_id, file_name, storage_path) values (ca, m, 'w.pdf', ca::text || '/w.pdf');
    raise exception '작업자가 문서를 기록함';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 8) 경영자(E): 수주·금액은 보이지만 쓰기는 막힘
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$
declare o uuid := (select v::uuid from t1 where k = 'order_a'); m uuid := (select v::uuid from t1 where k = 'mold_a');
begin
  assert (select count(*) from public.orders where id = o) = 1, '경영자가 수주를 못 봄';
  assert (select count(*) from public.mold_finance where mold_id = m) = 1, '경영자가 금형 금액을 못 봄';
  update public.orders set amount = 1 where id = o;
  assert (select amount from public.orders where id = o) = 100000000, '경영자가 수주를 수정함';
  begin
    perform public.add_mold(o, '{"op_no":"OP50"}'::jsonb);
    raise exception '경영자가 금형을 추가함';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 9) 다른 회사(B): 회사 A 의 어떤 M1 데이터도 못 보고, 연결도 못 함
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
declare
  ca uuid := (select v::uuid from t1 where k = 'company_a');
  cb uuid := (select v::uuid from t1 where k = 'company_b');
  o uuid := (select v::uuid from t1 where k = 'order_a');
  m uuid := (select v::uuid from t1 where k = 'mold_a');
  pb uuid;
begin
  assert (select count(*) from public.orders) = 0, 'B가 A의 수주를 봄';
  assert (select count(*) from public.molds) = 0, 'B가 A의 금형을 봄';
  assert (select count(*) from public.mold_finance) = 0, 'B가 A의 금형 금액을 봄';
  assert (select count(*) from public.mold_parts) = 0, 'B가 A의 파트리스트를 봄';
  assert (select count(*) from public.documents) = 0, 'B가 A의 문서를 봄';
  update public.molds set name = '해킹' where id = m;
  delete from public.mold_parts where mold_id = m;
  begin
    perform public.save_order(ca, null, '{"customer_id":"00000000-0000-0000-0000-000000000000","part_name":"x","due_date":"2027-01-01"}', '[]');
    raise exception 'B가 A 회사에 수주를 등록함';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.add_mold(o, '{}'::jsonb);
    raise exception 'B가 A의 수주에 금형을 추가함';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.clone_mold(m);
    raise exception 'B가 A의 금형을 복제함';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_mold_parts(m, '[]'::jsonb);
    raise exception 'B가 A의 파트리스트를 지움';
  exception when insufficient_privilege then null;
  end;

  -- B 회사 수주에 A 회사 거래처를 연결할 수 없다
  insert into public.partners (company_id, name, is_customer) values (cb, 'B고객', true) returning id into pb;
  begin
    perform public.save_order(cb, null,
      jsonb_build_object('customer_id', (select v from t1 where k = 'partner_a'), 'part_name', 'x', 'due_date', '2027-01-01'), '[]');
    raise exception 'B 수주에 A 거래처가 연결됨';
  exception when foreign_key_violation then null;
  end;
  -- B 회사 문서 기록에 A 회사 금형을 연결할 수 없다
  begin
    insert into public.documents (company_id, mold_id, file_name, storage_path) values (cb, m, 'x.pdf', cb::text || '/x.pdf');
    raise exception 'B 문서에 A 금형이 연결됨';
  exception when foreign_key_violation then null;
  end;
  -- B 는 자기 회사에서 정상 등록된다 (번호는 회사마다 따로)
  perform public.save_order(cb, null, jsonb_build_object('customer_id', pb, 'part_name', 'B품목', 'due_date', '2027-02-01'),
                            '[{"op_no":"OP10","die_type":"draw","amount":1}]');
  assert (select min(mold_no) from public.molds where company_id = cb) like 'DS-____-001', 'B 회사 금형번호가 1번부터가 아님';
end $$;

reset role;
do $$ begin
  assert (select name from public.molds where id = (select v::uuid from t1 where k = 'mold_a')) = 'FRT DOOR INNER',
    '다른 회사/작업자 수정이 반영됨';
  assert (select count(*) from public.mold_parts where mold_id = (select v::uuid from t1 where k = 'mold_a')) = 10,
    '다른 회사 삭제가 반영됨';
  assert (select count(*) from public.audit_logs where table_name = 'molds') >= 5, '금형 감사로그가 안 남음';
  assert (select count(*) from public.audit_logs where table_name = 'mold_finance' and row_id is not null) >= 1,
    '금형 금액 감사로그에 행 번호가 없음';
end $$;

-- 10) 익명은 M1 테이블을 못 본다
set role anon;
do $$ begin
  begin
    perform 1 from public.molds;
    raise exception '익명이 금형 테이블을 읽음';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'M1 RLS 테스트 통과' as result;
