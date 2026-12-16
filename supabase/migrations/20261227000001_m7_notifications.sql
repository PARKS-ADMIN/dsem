-- ============================================================
-- M7 1부 알림 (PRD 7.13 S101)
-- 알림 종류 7가지: 금형 납기 3일 전(진척 90% 미만), 금형 지연, 발주 납기 경과, 작업일보 종료 누락,
--                  가입 승인 요청, 고객 변경요청 등록, 설비 정지 30분 이상
-- · 가입 승인·고객 변경요청은 DB 가 바로 만든다(트리거·함수).
-- · 나머지(시간이 지나서 생기는 것)는 누군가 화면을 열 때 서버가 회사별로 5분에 한 번 점검해서 만든다 (D-071).
-- · 같은 일로 같은 사람에게 두 번 알리지 않도록 ref_key(무엇에 대한 알림인지)로 막는다.
-- 이 파일은 M6 파일(20261226000001_m6_ai.sql) 다음에 실행한다. 두 번 실행해도 괜찮다.
-- ============================================================

alter table public.notifications add column if not exists ref_key text;
update public.notifications set ref_key = id::text where ref_key is null;
alter table public.notifications alter column ref_key set default gen_random_uuid()::text;
alter table public.notifications alter column ref_key set not null;
create unique index if not exists notifications_once_idx on public.notifications (user_id, type, ref_key);

-- 회사별 마지막 점검 시각 (5분에 한 번만 점검)
alter table public.companies add column if not exists notified_at timestamptz;

-- 점검 차례 잡기: 5분이 지났으면 지금 시각을 적고 true. 여러 화면이 동시에 열려도 한 번만 true.
create or replace function public.claim_notification_check(p_company_id uuid, p_minutes int default 5) returns boolean
language sql security definer set search_path = public as $$
  with u as (
    update public.companies set notified_at = now()
     where id = p_company_id
       and (notified_at is null or notified_at < now() - make_interval(mins => p_minutes))
    returning 1
  )
  select exists (select 1 from u);
$$;
revoke all on function public.claim_notification_check(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_notification_check(uuid, int) to service_role;

-- 발주 납기 경과 알림도 ref_key 를 채운다 (기존 함수 교체)
create or replace function public.notify_overdue_purchase_orders(p_company_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Seoul')::date; v_n int;
begin
  with due as (
    update public.purchase_orders set overdue_notified_on = v_today
     where company_id = p_company_id and status in ('ordered','partial')
       and due_date < v_today and overdue_notified_on is null
    returning id, po_no, due_date, supplier_id
  ), ins as (
    insert into public.notifications (company_id, user_id, type, title, body, link, ref_key)
    select p_company_id, m.user_id, 'po_overdue',
           '납기 지난 발주 ' || d.po_no,
           coalesce((select name from public.partners where id = d.supplier_id), '') || ' · 납기 ' || to_char(d.due_date, 'MM/DD'),
           '/procurement/' || d.id,
           d.id::text || ':' || d.due_date
      from due d
      join public.memberships m on m.company_id = p_company_id and m.status = 'active' and m.role in ('admin','manager')
    on conflict (user_id, type, ref_key) do nothing
    returning 1
  )
  select count(*) into v_n from due;
  return v_n;
end $$;
revoke all on function public.notify_overdue_purchase_orders(uuid) from public, anon, authenticated;
grant execute on function public.notify_overdue_purchase_orders(uuid) to service_role;

-- 고객 변경요청이 등록되면 관리자·사무에게 바로 알림 (등록한 사람 본인은 빼고)
create or replace function public.notify_customer_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.requester = 'customer' or new.type = 'customer_request' then
    insert into public.notifications (company_id, user_id, type, title, body, link, ref_key)
    select new.company_id, m.user_id, 'customer_change',
           '고객 변경요청 ' || new.change_no,
           coalesce((select mold_no from public.molds where id = new.mold_id), '') || ' · ' || new.title,
           '/changes/' || new.id,
           new.id::text
      from public.memberships m
     where m.company_id = new.company_id and m.status = 'active' and m.role in ('admin','manager')
       and m.user_id is distinct from coalesce(new.created_by, auth.uid())
    on conflict (user_id, type, ref_key) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.notify_customer_change() from public, anon, authenticated;

drop trigger if exists notify_customer_change on public.change_records;
-- 저장 함수가 먼저 '내부'로 넣고 바로 요청자를 고치므로, 요청자·종류가 바뀔 때도 본다 (같은 변경은 한 번만 알림)
create trigger notify_customer_change after insert or update of requester, type on public.change_records
  for each row execute function public.notify_customer_change();

notify pgrst, 'reload schema';
