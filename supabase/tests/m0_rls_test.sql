-- M0 권한·격리 테스트 (PRD 11장 F0 완료 기준)
-- 실행: psql -v ON_ERROR_STOP=1 -f m0_rls_test.sql   → 마지막에 'M0 RLS 테스트 통과' 출력
\set ON_ERROR_STOP 1

-- 테스트 사용자 4명
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.kr', '{"name":"대표A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.kr', '{"name":"대표B"}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test.kr', '{"name":"작업자C"}'),
  ('00000000-0000-0000-0000-00000000000d', 'd@test.kr', '{"name":"반장D"}');

create temp table t_ctx (k text primary key, v text);
grant all on t_ctx to authenticated, service_role, anon;

-- 1) 프로필 자동 생성
do $$ begin
  assert (select count(*) from public.profiles) = 4, '프로필 자동 생성 실패';
  assert (select name from public.profiles where email = 'a@test.kr') = '대표A', '프로필 이름 저장 실패';
end $$;

-- 2) A가 회사 A, B가 회사 B를 만든다
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into t_ctx values ('company_a', public.create_company('대성엔지니어링'));
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into t_ctx values ('company_b', public.create_company('다른금형'));

-- 3) 기본 데이터가 들어갔는지 (A 시점)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare ca uuid := (select v::uuid from t_ctx where k = 'company_a');
begin
  assert (select count(*) from public.processes where company_id = ca) = 15, '공정 마스터 15개가 아님';
  assert (select count(*) from public.process_templates where company_id = ca) = 4, '템플릿 4개가 아님';
  assert (select count(*) from public.defect_types where company_id = ca) = 7, '불량유형 7개가 아님';
  assert (select count(*) from public.downtime_reasons where company_id = ca) = 6, '비가동 사유 6개가 아님';
  assert (select count(*) from public.process_template_steps s join public.process_templates t on t.id = s.template_id
          where t.company_id = ca and t.name = '드로우 금형') = 12, '드로우 템플릿 단계 12개가 아님';
end $$;

-- 4) ★ 회사 간 격리: A는 B 회사의 어떤 행도 못 본다
do $$
declare cb uuid := (select v::uuid from t_ctx where k = 'company_b');
begin
  assert (select count(*) from public.companies) = 1, 'A에게 회사가 1개만 보여야 함';
  assert (select count(*) from public.processes where company_id = cb) = 0, 'A가 B의 공정을 봄';
  assert (select count(*) from public.process_templates where company_id = cb) = 0, 'A가 B의 템플릿을 봄';
  assert (select count(*) from public.memberships where company_id = cb) = 0, 'A가 B의 소속을 봄';
  assert (select count(*) from public.audit_logs where company_id = cb) = 0, 'A가 B의 감사로그를 봄';
  assert (select count(*) from public.profiles) = 1, 'A가 다른 회사 사람 프로필을 봄';
end $$;

-- 5) A는 B 회사에 데이터를 넣을 수 없다
do $$
declare cb uuid := (select v::uuid from t_ctx where k = 'company_b');
begin
  begin
    insert into public.equipment (company_id, code, name) values (cb, 'X-1', '침입 설비');
    raise exception 'A가 B 회사에 설비를 넣었음';
  exception when insufficient_privilege then null;  -- RLS 위반 = 42501
  end;
  update public.companies set name = '해킹' where id = cb;
  assert not found, 'A가 B 회사 이름을 바꿈';
end $$;

-- 6) 초대코드 → 합류(승인 대기) → 승인
insert into t_ctx values ('invite_worker', public.create_invite((select v::uuid from t_ctx where k='company_a'), 'worker', 7));
insert into t_ctx values ('invite_manager', public.create_invite((select v::uuid from t_ctx where k='company_a'), 'manager', 7));

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.join_company((select v from t_ctx where k = 'invite_worker'));
do $$
declare ca uuid := (select v::uuid from t_ctx where k = 'company_a');
begin
  assert (select status from public.memberships where company_id = ca and user_id = auth.uid()) = 'pending', '대기 상태가 아님';
  assert (select count(*) from public.processes where company_id = ca) = 0, '승인 전인데 데이터가 보임';
  assert (select count(*) from public.companies where id = ca) = 1, '승인 대기 화면용 회사명이 안 보임';
end $$;

-- 잘못된 코드
do $$ begin
  begin
    perform public.join_company('WRONG123');
    raise exception '잘못된 코드로 합류됨';
  exception when invalid_parameter_value then null;
  end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select public.join_company((select v from t_ctx where k = 'invite_manager'));

-- 관리자 A에게 알림 2건
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.notifications where type = 'join_request') = 2, '가입 요청 알림이 2건이 아님';
end $$;

-- A가 C를 작업자, D를 사무로 승인
select public.set_member(m.id, 'worker', 'active') from public.memberships m
 where m.user_id = '00000000-0000-0000-0000-00000000000c';
select public.set_member(m.id, 'manager', 'active') from public.memberships m
 where m.user_id = '00000000-0000-0000-0000-00000000000d';

-- 7) 작업자 C: 기준정보는 보이지만 거래처·임률은 안 보이고, 쓰기 불가
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.partners (company_id, name, is_customer) values ((select v::uuid from t_ctx where k='company_a'), '현대모비스', true);
insert into public.labor_rates (company_id, target_type, rate_per_hour) values ((select v::uuid from t_ctx where k='company_a'), 'company', 60000);

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
declare ca uuid := (select v::uuid from t_ctx where k = 'company_a');
begin
  assert (select count(*) from public.processes where company_id = ca) = 15, '승인 후 공정이 안 보임';
  assert (select count(*) from public.partners) = 0, '작업자에게 거래처가 보임';
  assert (select count(*) from public.labor_rates) = 0, '작업자에게 임률이 보임';
  assert (select count(*) from public.memberships) = 1, '작업자에게 다른 사람 소속이 보임';
  begin
    insert into public.equipment (company_id, code, name) values (ca, 'MCT-01', 'MCT 1호기');
    raise exception '작업자가 설비를 등록함';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_invite(ca, 'admin', 7);
    raise exception '작업자가 초대코드를 만듦';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 8) 사무(D)는 설비 등록 가능, 거래처 보임
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into public.equipment (company_id, code, name, type)
values ((select v::uuid from t_ctx where k='company_a'), 'MCT-01', 'MCT 1호기', 'mct');
do $$ begin
  assert (select count(*) from public.partners) = 1, '사무에게 거래처가 안 보임';
end $$;

-- 9) 마지막 관리자 보호
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  begin
    perform public.set_member(m.id, 'manager', 'active') from public.memberships m
     where m.user_id = '00000000-0000-0000-0000-00000000000a';
    raise exception '마지막 관리자가 강등됨';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 10) 작업자 PIN: 설정, 해시 비공개, 확인·잠금
insert into public.workers (company_id, name) values ((select v::uuid from t_ctx where k='company_a'), '김철수');
select public.set_worker_pin((select id from public.workers where name = '김철수'), '1234');
do $$ begin
  begin
    perform 1 from public.worker_pins;
    raise exception 'PIN 해시 테이블이 읽힘';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.workers_with_pin((select company_id from public.workers where name = '김철수'))) = 1,
    'PIN 설정 작업자 목록 이상';
  begin
    perform public.set_worker_pin((select id from public.workers where name = '김철수'), '12a4');
    raise exception '잘못된 PIN 형식이 저장됨';
  exception when invalid_parameter_value then null;
  end;
end $$;

reset role;
set role service_role;
do $$
declare ca uuid := (select v::uuid from t_ctx where k = 'company_a');
        w uuid := (select id from public.workers where name = '김철수');
begin
  assert public.verify_worker_pin(ca, w, '1234') = 'ok', '맞는 PIN 실패';
  assert public.verify_worker_pin(ca, w, '0000') = 'wrong', '틀린 PIN 1회';
  assert public.verify_worker_pin(ca, w, '0000') = 'wrong', '틀린 PIN 2회';
  assert public.verify_worker_pin(ca, w, '0000') = 'locked', '3회 틀리면 잠김';
  assert public.verify_worker_pin(ca, w, '1234') = 'locked', '잠긴 동안은 맞아도 잠김';
  assert public.verify_worker_pin((select v::uuid from t_ctx where k='company_b'), w, '1234') = 'wrong', '다른 회사 단말로 PIN 확인됨';
end $$;
reset role;

-- 11) 감사로그: 회사명 변경이 기록된다
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.companies set name = '(주)대성엔지니어링' where id = (select v::uuid from t_ctx where k='company_a');
do $$ begin
  assert exists (
    select 1 from public.audit_logs
    where table_name = 'companies' and action = 'update'
      and changed_fields -> 'name' ->> 1 = '(주)대성엔지니어링'
      and user_id = auth.uid()), '감사로그에 회사명 변경이 없음';
end $$;

-- 12) 자동 번호
do $$
declare ca uuid := (select v::uuid from t_ctx where k = 'company_a'); n1 text; n2 text;
begin
  n1 := public.next_number(ca, 'SO');
  n2 := public.next_number(ca, 'SO');
  assert n1 like 'SO-____-001' and n2 like 'SO-____-002', format('자동 번호 이상: %s, %s', n1, n2);
end $$;

-- 13) 익명은 아무것도 못 본다
reset role;
set role anon;
do $$ begin
  begin
    perform 1 from public.companies;
    raise exception '익명이 회사 테이블을 읽음';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'M0 RLS 테스트 통과' as result;
