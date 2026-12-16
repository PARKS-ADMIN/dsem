-- ============================================================
-- M5 1부 매출·수금·미수 (PRD F4-3·F4-4, 7.3 S23~S25, 8.2 sales/payments, 10.8)
-- 미수금·수주잔고는 저장하지 않고 화면을 열 때 계산한다.
-- 이 파일은 M4 3부 파일(20261223000001_m4_costs.sql) 다음에 실행한다. 두 번 실행해도 괜찮다.
-- ============================================================

do $$ begin
  create type public.sales_status as enum ('normal','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.payment_method as enum ('transfer','bill','e_bill','card','cash');
exception when duplicate_object then null; end $$;

-- 매출 (계산서 기준). 금형은 선택
create table if not exists public.sales (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  order_id      uuid not null,
  mold_id       uuid,
  sales_date    date not null default ((now() at time zone 'Asia/Seoul')::date),
  supply_amount bigint not null check (supply_amount between 1 and 1000000000000),
  vat_amount    bigint not null default 0 check (vat_amount between 0 and 100000000000),
  status        public.sales_status not null default 'normal',
  memo          text,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  updated_at    timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, order_id) references public.orders(company_id, id),
  foreign key (company_id, mold_id) references public.molds(company_id, id)
);
create index if not exists sales_order_idx on public.sales (order_id);
create index if not exists sales_date_idx on public.sales (company_id, sales_date);

-- 수금 (고객사에서 받은 돈). 여러 매출에 나눠 배분한다
create table if not exists public.payments (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  partner_id uuid not null,
  paid_on    date not null default ((now() at time zone 'Asia/Seoul')::date),
  amount     bigint not null check (amount between 1 and 1000000000000),
  method     public.payment_method not null default 'transfer',
  memo       text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, partner_id) references public.partners(company_id, id)
);
create index if not exists payments_partner_idx on public.payments (company_id, partner_id, paid_on);

create table if not exists public.payment_allocations (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  payment_id uuid not null,
  sales_id   uuid not null,
  amount     bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (payment_id, sales_id),
  foreign key (company_id, payment_id) references public.payments(company_id, id) on delete cascade,
  foreign key (company_id, sales_id) references public.sales(company_id, id)
);
create index if not exists payment_allocations_sales_idx on public.payment_allocations (sales_id);

-- ── 규칙은 DB 가 지킨다 (어느 경로로 저장해도) ──────────────────
-- ① 매출의 금형은 그 수주의 금형이어야 한다
create or replace function public.sales_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_alloc bigint;
begin
  if new.mold_id is not null and not exists (
    select 1 from public.molds where id = new.mold_id and order_id = new.order_id and company_id = new.company_id) then
    raise exception '그 수주의 금형이 아닙니다' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    select coalesce(sum(amount), 0) into v_alloc from public.payment_allocations where sales_id = new.id;
    if new.status = 'cancelled' and v_alloc > 0 then
      raise exception '수금이 배분된 매출은 취소할 수 없습니다. 수금을 먼저 지우세요' using errcode = '22023';
    end if;
    if new.supply_amount + new.vat_amount < v_alloc then
      raise exception '이미 수금된 금액보다 작게 바꿀 수 없습니다' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sales_check on public.sales;
create trigger sales_check before insert or update on public.sales for each row execute function public.sales_check();

-- ② 배분: 같은 고객사의 정상 매출에만, 매출의 미수보다 많이, 수금액보다 많이 배분할 수 없다
create or replace function public.payment_allocation_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record; p record; v_sales_alloc bigint; v_pay_alloc bigint;
begin
  select sa.*, o.customer_id into s from public.sales sa join public.orders o on o.id = sa.order_id
   where sa.id = new.sales_id and sa.company_id = new.company_id for update of sa;
  select * into p from public.payments where id = new.payment_id and company_id = new.company_id for update;
  if s.id is null or p.id is null then
    raise exception '매출 또는 수금을 찾을 수 없습니다' using errcode = '22023';
  end if;
  if s.status = 'cancelled' then
    raise exception '취소된 매출에는 배분할 수 없습니다' using errcode = '22023';
  end if;
  if s.customer_id <> p.partner_id then
    raise exception '다른 고객사의 매출에는 배분할 수 없습니다' using errcode = '22023';
  end if;
  select coalesce(sum(amount), 0) into v_sales_alloc from public.payment_allocations where sales_id = new.sales_id;
  if v_sales_alloc > s.supply_amount + s.vat_amount then
    raise exception '미수금보다 많이 배분할 수 없습니다' using errcode = '22023';
  end if;
  select coalesce(sum(amount), 0) into v_pay_alloc from public.payment_allocations where payment_id = new.payment_id;
  if v_pay_alloc > p.amount then
    raise exception '수금액보다 많이 배분할 수 없습니다' using errcode = '22023';
  end if;
  return null;
end $$;
drop trigger if exists payment_allocation_check on public.payment_allocations;
create constraint trigger payment_allocation_check after insert or update on public.payment_allocations
  for each row execute function public.payment_allocation_check();

-- ③ 수금액을 배분 합계보다 작게 바꿀 수 없다
create or replace function public.payment_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.amount < (select coalesce(sum(amount), 0) from public.payment_allocations where payment_id = new.id) then
    raise exception '배분한 금액보다 작게 바꿀 수 없습니다' using errcode = '22023';
  end if;
  if new.partner_id <> old.partner_id and exists (select 1 from public.payment_allocations where payment_id = new.id) then
    raise exception '배분된 수금의 고객사는 바꿀 수 없습니다' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists payment_check on public.payments;
create trigger payment_check before update on public.payments for each row execute function public.payment_check();

-- updated_at · 감사 로그
drop trigger if exists set_updated_at on public.sales;
create trigger set_updated_at before update on public.sales for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.payments;
create trigger set_updated_at before update on public.payments for each row execute function public.set_updated_at();
drop trigger if exists audit on public.sales;
create trigger audit after insert or update or delete on public.sales for each row execute function public.audit_row();
drop trigger if exists audit on public.payments;
create trigger audit after insert or update or delete on public.payments for each row execute function public.audit_row();
drop trigger if exists audit on public.payment_allocations;
create trigger audit after insert or update or delete on public.payment_allocations for each row execute function public.audit_row();

-- ── 권한: 보기 admin·manager·executive / 쓰기 admin·manager (PRD 4.2) ──
alter table public.sales enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
do $$
declare tb text;
begin
  foreach tb in array array['sales','payments','payment_allocations'] loop
    execute format('drop policy if exists %I on public.%I', tb || '_select', tb);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_role(company_id, array[''admin'',''manager'',''executive'']::member_role[]))', tb || '_select', tb);
    execute format('drop policy if exists %I on public.%I', tb || '_write', tb);
    execute format('create policy %I on public.%I for all to authenticated using (public.has_role(company_id, array[''admin'',''manager'']::member_role[])) with check (public.has_role(company_id, array[''admin'',''manager'']::member_role[]))', tb || '_write', tb);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tb);
    execute format('grant all on public.%I to service_role', tb);
  end loop;
end $$;

-- ── 수금 저장: 수금 1건 + 배분 여러 줄을 한 번에 (하나라도 틀리면 전부 취소) ──
-- p = {partner_id, paid_on, amount, method, memo, allocations: [{sales_id, amount}]}
create or replace function public.save_payment(p_company_id uuid, p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_id uuid; a jsonb;
begin
  if not public.has_role(p_company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  insert into public.payments (company_id, partner_id, paid_on, amount, method, memo)
  values (p_company_id, (p ->> 'partner_id')::uuid,
          coalesce((p ->> 'paid_on')::date, (now() at time zone 'Asia/Seoul')::date),
          (p ->> 'amount')::bigint, coalesce((p ->> 'method')::public.payment_method, 'transfer'),
          nullif(trim(p ->> 'memo'), ''))
  returning id into v_id;
  for a in select * from jsonb_array_elements(coalesce(p -> 'allocations', '[]'::jsonb)) loop
    if coalesce((a ->> 'amount')::bigint, 0) > 0 then
      insert into public.payment_allocations (company_id, payment_id, sales_id, amount)
      values (p_company_id, v_id, (a ->> 'sales_id')::uuid, (a ->> 'amount')::bigint);
    end if;
  end loop;
  return v_id;
end $$;
revoke execute on function public.save_payment(uuid, jsonb) from public, anon;
grant execute on function public.save_payment(uuid, jsonb) to authenticated, service_role;
