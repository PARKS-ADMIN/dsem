-- ============================================================
-- M4 1부 공급조달: 발주·발주 품목·입고 (PRD 5장 F5, 7.7 S52·S53, 8.2)
-- 이 파일은 M3 파일(20261220000001_m3_equipment.sql) 다음에 실행한다. 두 번 실행해도 괜찮다.
-- ============================================================

do $$ begin
  create type public.po_type as enum ('material','standard_part','outsourcing');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.po_status as enum ('draft','ordered','partial','received','cancelled');
exception when duplicate_object then null; end $$;

-- ============================================================
-- 발주
-- ============================================================
create table if not exists public.purchase_orders (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete cascade,
  po_no               text not null,
  type                public.po_type not null,
  supplier_id         uuid not null,
  mold_id             uuid,
  order_date          date not null default ((now() at time zone 'Asia/Seoul')::date),
  due_date            date,
  status              public.po_status not null default 'draft',
  supply_amount       bigint not null default 0 check (supply_amount >= 0),
  vat_amount          bigint not null default 0 check (vat_amount >= 0),
  confirmed_at        timestamptz,
  confirmed_by        uuid references auth.users(id) on delete set null,
  memo                text,
  overdue_notified_on date,                 -- 납기 경과 알림을 한 번만 보내려고
  created_at          timestamptz not null default now(),
  created_by          uuid default auth.uid(),
  updated_at          timestamptz not null default now(),
  unique (company_id, po_no),
  unique (company_id, id),
  foreign key (company_id, supplier_id) references public.partners(company_id, id) on delete restrict,
  foreign key (company_id, mold_id)     references public.molds(company_id, id) on delete restrict
);
create index if not exists purchase_orders_company_status_idx on public.purchase_orders (company_id, status, due_date);
create index if not exists purchase_orders_mold_idx on public.purchase_orders (mold_id);

create table if not exists public.purchase_order_items (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  po_id        uuid not null,
  sort         int not null default 0,
  part_id      uuid,
  task_id      uuid,                         -- 외주가공이면 공정 연결
  description  text not null check (length(trim(description)) > 0),
  spec         text,
  qty          numeric(12,2) not null check (qty > 0),
  unit_price   bigint not null default 0 check (unit_price >= 0),
  amount       bigint not null default 0 check (amount >= 0),
  received_qty numeric(12,2) not null default 0 check (received_qty >= 0),
  received_on  date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, po_id)   references public.purchase_orders(company_id, id) on delete cascade,
  foreign key (company_id, part_id) references public.mold_parts(company_id, id) on delete set null (part_id),
  foreign key (company_id, task_id) references public.mold_tasks(company_id, id) on delete set null (task_id)
);
create index if not exists purchase_order_items_po_idx on public.purchase_order_items (po_id, sort);
create index if not exists purchase_order_items_part_idx on public.purchase_order_items (part_id);
create index if not exists purchase_order_items_task_idx on public.purchase_order_items (task_id);

-- mold_parts 는 (company_id, id) 짝 키가 M1 에 없었다
do $$ begin
  alter table public.mold_parts add constraint mold_parts_company_id_id_key unique (company_id, id);
exception when duplicate_table or duplicate_object then null; end $$;

-- updated_at · 감사로그
drop trigger if exists set_updated_at on public.purchase_orders;
create trigger set_updated_at before update on public.purchase_orders for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.purchase_order_items;
create trigger set_updated_at before update on public.purchase_order_items for each row execute function public.set_updated_at();
drop trigger if exists audit on public.purchase_orders;
create trigger audit after insert or update or delete on public.purchase_orders for each row execute function public.audit_row();
drop trigger if exists audit on public.purchase_order_items;
create trigger audit after insert or update or delete on public.purchase_order_items for each row execute function public.audit_row();

-- ============================================================
-- RLS: 관리자·사무 쓰기, 경영자 보기, 작업자 못 봄 (PRD 4.2, 8.5)
-- ============================================================
alter table public.purchase_orders      enable row level security;
alter table public.purchase_order_items enable row level security;

drop policy if exists purchase_orders_select on public.purchase_orders;
create policy purchase_orders_select on public.purchase_orders for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));
drop policy if exists purchase_orders_write on public.purchase_orders;
create policy purchase_orders_write on public.purchase_orders for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

drop policy if exists purchase_order_items_select on public.purchase_order_items;
create policy purchase_order_items_select on public.purchase_order_items for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));
drop policy if exists purchase_order_items_write on public.purchase_order_items;
create policy purchase_order_items_write on public.purchase_order_items for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- ============================================================
-- 발주 저장 (작성 상태에서만). 품목은 통째로 바꾼다. 실패하면 전부 취소.
-- p_po:    {type, supplier_id, mold_id?, order_date, due_date?, memo?}
-- p_items: [{part_id?, task_id?, description, spec?, qty, unit_price}]
-- 금액 = 수량 × 단가(원 단위 반올림), 세액 = 공급가 합의 10% (원 미만 버림)
-- ============================================================
create or replace function public.save_purchase_order(p_company_id uuid, p_po_id uuid, p_po jsonb, p_items jsonb)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id     uuid := p_po_id;
  v_type   public.po_type := nullif(p_po ->> 'type', '')::public.po_type;
  v_mold   uuid := nullif(p_po ->> 'mold_id', '')::uuid;
  v_status public.po_status;
  v_i      jsonb;
  v_n      int := 0;
  v_part   uuid;
  v_task   uuid;
  v_qty    numeric;
  v_price  bigint;
  v_sum    bigint := 0;
begin
  if not public.has_role(p_company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if v_type is null then raise exception '발주 유형을 고르세요' using errcode = '22023'; end if;
  if nullif(p_po ->> 'supplier_id', '') is null then raise exception '거래처를 고르세요' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception '품목을 한 줄 이상 입력하세요' using errcode = '22023'; end if;
  if (p_po ->> 'due_date') is not null and (p_po ->> 'due_date') <> ''
     and (p_po ->> 'due_date')::date < coalesce(nullif(p_po ->> 'order_date', '')::date, (now() at time zone 'Asia/Seoul')::date) then
    raise exception '납기가 발주일보다 빠릅니다' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.purchase_orders (company_id, po_no, type, supplier_id, mold_id, order_date, due_date, memo)
    values (p_company_id, public.next_number(p_company_id, 'PO'), v_type, (p_po ->> 'supplier_id')::uuid, v_mold,
            coalesce(nullif(p_po ->> 'order_date', '')::date, (now() at time zone 'Asia/Seoul')::date),
            nullif(p_po ->> 'due_date', '')::date, nullif(trim(p_po ->> 'memo'), ''))
    returning id into v_id;
  else
    select status into v_status from public.purchase_orders where id = v_id and company_id = p_company_id for update;
    if not found then raise exception '발주를 찾을 수 없습니다' using errcode = '22023'; end if;
    if v_status <> 'draft' then raise exception '발주 확정 뒤에는 고칠 수 없습니다. 취소하고 새로 만드세요' using errcode = '22023'; end if;
    update public.purchase_orders set
      type        = v_type,
      supplier_id = (p_po ->> 'supplier_id')::uuid,
      mold_id     = v_mold,
      order_date  = coalesce(nullif(p_po ->> 'order_date', '')::date, order_date),
      due_date    = nullif(p_po ->> 'due_date', '')::date,
      memo        = nullif(trim(p_po ->> 'memo'), '')
    where id = v_id;
    delete from public.purchase_order_items where po_id = v_id and company_id = p_company_id;
  end if;

  for v_i in select * from jsonb_array_elements(p_items) loop
    v_n := v_n + 1;
    v_part  := nullif(v_i ->> 'part_id', '')::uuid;
    v_task  := nullif(v_i ->> 'task_id', '')::uuid;
    v_qty   := nullif(v_i ->> 'qty', '')::numeric;
    v_price := coalesce(nullif(v_i ->> 'unit_price', '')::bigint, 0);
    if v_qty is null or v_qty <= 0 then raise exception '%번째 품목의 수량을 입력하세요', v_n using errcode = '22023'; end if;
    if v_task is not null and v_type <> 'outsourcing' then
      raise exception '공정 연결은 외주가공 발주에서만 할 수 있습니다' using errcode = '22023';
    end if;
    -- 연결한 부품·공정은 이 발주의 금형 것이어야 한다
    if v_part is not null and not exists (
      select 1 from public.mold_parts where id = v_part and company_id = p_company_id and (v_mold is null or mold_id = v_mold)) then
      raise exception '%번째 품목의 부품이 이 금형 것이 아닙니다', v_n using errcode = '22023';
    end if;
    if v_task is not null and not exists (
      select 1 from public.mold_tasks where id = v_task and company_id = p_company_id and (v_mold is null or mold_id = v_mold)) then
      raise exception '%번째 품목의 공정이 이 금형 것이 아닙니다', v_n using errcode = '22023';
    end if;
    insert into public.purchase_order_items (company_id, po_id, sort, part_id, task_id, description, spec, qty, unit_price, amount)
    values (p_company_id, v_id, v_n, v_part, v_task, trim(coalesce(v_i ->> 'description', '')),
            nullif(trim(v_i ->> 'spec'), ''), v_qty, v_price, round(v_qty * v_price)::bigint);
    v_sum := v_sum + round(v_qty * v_price)::bigint;
  end loop;

  update public.purchase_orders set supply_amount = v_sum, vat_amount = floor(v_sum / 10.0)::bigint where id = v_id;
  return v_id;
end $$;

-- ============================================================
-- 발주 확정: 작성 → 발주완료. 연결 부품은 '발주', 연결 공정은 '외주'로 표시
-- ============================================================
create or replace function public.confirm_purchase_order(p_po_id uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare v_po public.purchase_orders;
begin
  select * into v_po from public.purchase_orders where id = p_po_id for update;
  if not found or not public.has_role(v_po.company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if v_po.status <> 'draft' then raise exception '작성 중인 발주만 확정할 수 있습니다' using errcode = '22023'; end if;
  update public.purchase_orders set status = 'ordered', confirmed_at = now(), confirmed_by = auth.uid() where id = p_po_id;
  update public.mold_parts set status = 'ordered'
   where company_id = v_po.company_id and status = 'waiting'
     and id in (select part_id from public.purchase_order_items where po_id = p_po_id and part_id is not null);
  update public.mold_tasks set is_outsourced = true, equipment_id = null
   where company_id = v_po.company_id and not is_outsourced
     and id in (select task_id from public.purchase_order_items where po_id = p_po_id and task_id is not null);
end $$;

-- ============================================================
-- 입고 처리: 이번에 들어온 수량을 더한다. 남은 수량보다 많으면 막는다.
-- p_items: [{id, qty}]  (qty = 이번 입고 수량, 0 이면 건너뜀)
-- 품목을 다 받으면: 부품 '입고', 외주 공정 '완료'(실적 종료 = 입고일 퇴근시각)
-- 돌려주는 값: 이번에 완료된 공정이 있는 금형 id 목록 (진척률 다시 계산용)
-- ============================================================
create or replace function public.receive_purchase_order(p_po_id uuid, p_received_on date, p_items jsonb) returns uuid[]
language plpgsql security invoker set search_path = public as $$
declare
  v_po    public.purchase_orders;
  v_i     jsonb;
  v_it    public.purchase_order_items;
  v_qty   numeric;
  v_any   boolean := false;
  v_end   timestamptz;
  v_molds uuid[] := '{}';
  v_mold  uuid;
begin
  select * into v_po from public.purchase_orders where id = p_po_id for update;
  if not found or not public.has_role(v_po.company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if v_po.status not in ('ordered','partial') then raise exception '발주완료·부분입고 상태에서만 입고할 수 있습니다' using errcode = '22023'; end if;
  if p_received_on is null then raise exception '입고일을 입력하세요' using errcode = '22023'; end if;
  if p_received_on > (now() at time zone 'Asia/Seoul')::date then raise exception '입고일이 오늘보다 뒤입니다' using errcode = '22023'; end if;

  select ((p_received_on + c.work_end) at time zone 'Asia/Seoul') into v_end from public.companies c where c.id = v_po.company_id;

  for v_i in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_qty := coalesce(nullif(v_i ->> 'qty', '')::numeric, 0);
    if v_qty = 0 then continue; end if;
    if v_qty < 0 then raise exception '입고 수량은 0 이상이어야 합니다' using errcode = '22023'; end if;
    select * into v_it from public.purchase_order_items
     where id = (v_i ->> 'id')::uuid and po_id = p_po_id for update;
    if not found then raise exception '품목을 찾을 수 없습니다' using errcode = '22023'; end if;
    if v_it.received_qty + v_qty > v_it.qty then
      raise exception '''%'' 입고 수량이 남은 수량(%)보다 많습니다', v_it.description, v_it.qty - v_it.received_qty using errcode = '22023';
    end if;
    update public.purchase_order_items set received_qty = received_qty + v_qty, received_on = p_received_on where id = v_it.id;
    v_any := true;

    if v_it.received_qty + v_qty >= v_it.qty then
      if v_it.part_id is not null then
        update public.mold_parts set status = 'received' where id = v_it.part_id and status in ('waiting','ordered');
      end if;
      if v_it.task_id is not null then
        update public.mold_tasks set status = 'done', actual_end = v_end,
               actual_start = coalesce(actual_start, v_po.confirmed_at)
         where id = v_it.task_id and status not in ('done','cancelled')
        returning mold_id into v_mold;
        if v_mold is not null then v_molds := v_molds || v_mold; end if;
      end if;
    end if;
  end loop;
  if not v_any then raise exception '입고 수량을 한 개 이상 입력하세요' using errcode = '22023'; end if;

  update public.purchase_orders set status = case
      when not exists (select 1 from public.purchase_order_items where po_id = p_po_id and received_qty < qty) then 'received'::public.po_status
      else 'partial'::public.po_status end
   where id = p_po_id;
  return v_molds;
end $$;

-- ============================================================
-- 발주 취소: 입고된 품목이 있으면 막는다. '발주' 표시된 부품은 다른 발주가 없으면 '대기'로 되돌린다
-- ============================================================
create or replace function public.cancel_purchase_order(p_po_id uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare v_po public.purchase_orders;
begin
  select * into v_po from public.purchase_orders where id = p_po_id for update;
  if not found or not public.has_role(v_po.company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if v_po.status in ('cancelled','received') then raise exception '이미 끝난 발주입니다' using errcode = '22023'; end if;
  if exists (select 1 from public.purchase_order_items where po_id = p_po_id and received_qty > 0) then
    raise exception '이미 입고된 품목이 있어 취소할 수 없습니다' using errcode = '22023';
  end if;
  update public.purchase_orders set status = 'cancelled' where id = p_po_id;
  update public.mold_parts p set status = 'waiting'
   where p.company_id = v_po.company_id and p.status = 'ordered'
     and p.id in (select part_id from public.purchase_order_items where po_id = p_po_id and part_id is not null)
     and not exists (
       select 1 from public.purchase_order_items i join public.purchase_orders o on o.id = i.po_id
        where i.part_id = p.id and o.id <> p_po_id and o.status in ('ordered','partial','received'));
end $$;

-- ============================================================
-- 납기 경과 발주 알림 (관리자·사무에게 발주마다 한 번). 화면을 열 때 서버가 부른다.
-- 돌려주는 값: 이번에 새로 알린 발주 수
-- ============================================================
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
    insert into public.notifications (company_id, user_id, type, title, body, link)
    select p_company_id, m.user_id, 'po_overdue',
           '납기 지난 발주 ' || d.po_no,
           coalesce((select name from public.partners where id = d.supplier_id), '') || ' · 납기 ' || to_char(d.due_date, 'MM/DD'),
           '/procurement/' || d.id
      from due d
      join public.memberships m on m.company_id = p_company_id and m.status = 'active' and m.role in ('admin','manager')
    returning 1
  )
  select count(*) into v_n from due;
  return v_n;
end $$;

revoke all on function public.notify_overdue_purchase_orders(uuid) from public, anon, authenticated;
grant execute on function public.notify_overdue_purchase_orders(uuid) to service_role;
grant execute on function public.save_purchase_order(uuid, uuid, jsonb, jsonb),
                         public.confirm_purchase_order(uuid),
                         public.receive_purchase_order(uuid, date, jsonb),
                         public.cancel_purchase_order(uuid) to authenticated;

grant select, insert, update, delete on public.purchase_orders, public.purchase_order_items to authenticated;
grant all on public.purchase_orders, public.purchase_order_items to service_role;
grant execute on function public.save_purchase_order(uuid, uuid, jsonb, jsonb),
                         public.confirm_purchase_order(uuid),
                         public.receive_purchase_order(uuid, date, jsonb),
                         public.cancel_purchase_order(uuid) to service_role;
