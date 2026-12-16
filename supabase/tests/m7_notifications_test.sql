-- M7 알림 DB 테스트 (고객 변경요청 즉시 알림, 같은 알림 한 번만, 점검 차례 5분, 내 알림만 보기)
--   A = 회사 A 관리자, B = 회사 B 관리자, C = 회사 A 작업자, D = 회사 A 사무
\set ON_ERROR_STOP 1

create temp table t10 (k text primary key, v text);
grant all on t10 to authenticated, service_role, anon;
insert into t10 select 'company_a', id::text from public.companies where name = '(주)대성엔지니어링';
insert into t10 select 'company_b', id::text from public.companies where name = '다른금형';
insert into t10 select 'mold', id::text from public.molds where company_id = (select v::uuid from t10 where k = 'company_a') limit 1;

-- 관리자 A 가 고객요청 변경 등록 → 사무 D 는 알림, 등록한 A 본인·작업자 C·회사 B 는 없음
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare a uuid := (select v::uuid from t10 where k = 'company_a'); v_id uuid;
begin
  v_id := public.save_change_record(a, null, jsonb_build_object(
    'mold_id', (select v from t10 where k = 'mold'), 'type', 'eo', 'title', '알림 테스트 요청', 'requester', 'customer'));
  insert into t10 values ('ch', v_id);
  -- 내부 설계변경은 알림 없음
  perform public.save_change_record(a, null, jsonb_build_object(
    'mold_id', (select v from t10 where k = 'mold'), 'type', 'eo', 'title', '내부 변경', 'requester', 'internal'));
end $$;
reset role;

do $$
declare ch text := (select v from t10 where k = 'ch');
begin
  assert (select count(*) from public.notifications where type = 'customer_change' and ref_key = ch
          and user_id = '00000000-0000-0000-0000-00000000000d') = 1, '사무 D 에게 알림';
  assert (select count(*) from public.notifications where type = 'customer_change' and ref_key = ch
          and user_id in ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000b')) = 0,
         '등록한 본인·작업자·다른 회사는 알림 없음';
  assert (select link from public.notifications where type = 'customer_change' and ref_key = ch limit 1) = '/changes/' || ch, '변경 화면으로 연결';
  assert not exists (select 1 from public.notifications where title like '%내부 변경%'), '내부 변경은 알림 없음';
end $$;

-- 같은 사람·같은 일은 한 번만 (서버가 넣을 때)
set role service_role;
do $$
declare a uuid := (select v::uuid from t10 where k = 'company_a'); n int;
begin
  insert into public.notifications (company_id, user_id, type, title, ref_key)
  values (a, '00000000-0000-0000-0000-00000000000d', 'mold_late', '금형 지연 X', 'm:2026-12-20')
  on conflict (user_id, type, ref_key) do nothing;
  insert into public.notifications (company_id, user_id, type, title, ref_key)
  values (a, '00000000-0000-0000-0000-00000000000d', 'mold_late', '금형 지연 X', 'm:2026-12-20')
  on conflict (user_id, type, ref_key) do nothing;
  select count(*) into n from public.notifications where type = 'mold_late' and ref_key = 'm:2026-12-20';
  assert n = 1, '중복 알림 막힘';
  -- 점검 차례: 처음은 true, 5분 안에 다시 부르면 false
  assert public.claim_notification_check(a), '첫 점검';
  assert not public.claim_notification_check(a), '5분 안 두 번째는 안 함';
  update public.companies set notified_at = now() - interval '6 minutes' where id = a;
  assert public.claim_notification_check(a), '5분 지나면 다시 점검';
end $$;
reset role;

-- 로그인 사용자는 점검 함수를 직접 부를 수 없다
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  perform public.claim_notification_check((select v::uuid from t10 where k = 'company_a'));
  raise exception '사용자가 점검 함수를 부름';
exception when insufficient_privilege then null;
end $$;

-- 남의 알림은 안 보이고, 읽음 표시도 못 한다
do $$
begin
  assert (select count(*) from public.notifications where user_id <> '00000000-0000-0000-0000-00000000000a') = 0, '남의 알림 안 보임';
  update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-00000000000d';
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000d' and read_at is not null) = 0, '남의 알림 읽음 처리 안 됨';
end $$;

select 'm7_notifications_test OK';
