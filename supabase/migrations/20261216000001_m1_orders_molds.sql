-- ============================================================
-- M1 수주·금형: 수주, 금형, 금형 금액, 파트리스트, 도면·문서
-- PRD 7.3(S20~S22), 7.4(S30~S31), 8.2, 8.5
-- 이 파일은 M0 파일(20261215000001_m0_base.sql) 다음에 한 번만 실행한다.
-- ============================================================

-- ───────── 열거형 ─────────
create type public.order_status as enum ('in_progress','delivered','cancelled');
create type public.mold_status as enum
  ('waiting','design','machining','heat_treat','assembly','tryout','rework','done','delivered','cancelled');
create type public.signal_color as enum ('green','yellow','red');
create type public.part_source as enum ('make','buy','outsource');
create type public.part_status as enum ('waiting','ordered','received','in_progress','done');

-- 다른 회사 데이터를 연결하지 못하게 (company_id, id) 짝으로 외래키를 건다
alter table public.partners add constraint partners_company_id_id_key unique (company_id, id);

-- ============================================================
-- 수주
-- ============================================================
create table public.orders (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  order_no     text not null,
  customer_id  uuid not null,
  order_date   date not null default ((now() at time zone 'Asia/Seoul')::date),
  project_name text,
  part_no      text,
  part_name    text not null check (length(trim(part_name)) > 0),
  due_date     date not null,
  amount       bigint not null default 0 check (amount >= 0),
  status       public.order_status not null default 'in_progress',
  memo         text,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  unique (company_id, order_no),
  unique (company_id, id),
  foreign key (company_id, customer_id) references public.partners(company_id, id) on delete restrict
);
create index on public.orders (company_id, status, due_date);
create index orders_text_trgm on public.orders
  using gin ((coalesce(order_no,'') || ' ' || coalesce(project_name,'') || ' ' || coalesce(part_no,'') || ' ' || part_name)
             extensions.gin_trgm_ops);

-- ============================================================
-- 금형 (= 품번의 OP 1개)
-- ============================================================
create table public.molds (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  order_id        uuid not null,
  mold_no         text not null,
  op_no           text,
  die_type        public.die_type not null default 'other',
  name            text not null check (length(trim(name)) > 0),
  size_text       text,
  weight_kg       numeric(10,1) check (weight_kg is null or weight_kg >= 0),
  material        text,
  manager_user_id uuid references auth.users(id) on delete set null,
  planned_start   date,
  due_date        date,
  delivered_on    date,
  status          public.mold_status not null default 'waiting',
  -- 아래 셋은 계산 결과 캐시 (PRD 10.2·10.3, M2 에서 작업일보로 갱신)
  progress_pct    numeric(5,1) not null default 0,
  expected_finish date,
  signal          public.signal_color,
  cloned_from     uuid references public.molds(id) on delete set null,
  memo            text,
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now(),
  unique (company_id, mold_no),
  unique (company_id, id),
  foreign key (company_id, order_id) references public.orders(company_id, id) on delete restrict
);
create index on public.molds (company_id, status, due_date);
create index on public.molds (order_id);
create index molds_no_trgm on public.molds using gin (mold_no extensions.gin_trgm_ops);
create index molds_name_trgm on public.molds using gin (name extensions.gin_trgm_ops);

-- 금형 금액: 작업자는 못 읽게 따로 둔다 (PRD 8.1)
create table public.mold_finance (
  mold_id         uuid primary key,
  company_id      uuid not null references public.companies(id) on delete cascade,
  contract_amount bigint not null default 0 check (contract_amount >= 0),
  target_cost     bigint check (target_cost is null or target_cost >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (company_id, mold_id) references public.molds(company_id, id) on delete cascade
);

-- 파트리스트 (E-BOM)
create table public.mold_parts (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  mold_id    uuid not null,
  part_no    text,
  name       text not null check (length(trim(name)) > 0),
  material   text,
  spec       text,
  qty        numeric(12,2) not null default 1 check (qty >= 0),
  source     public.part_source not null default 'make',
  status     public.part_status not null default 'waiting',
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, mold_id) references public.molds(company_id, id) on delete cascade
);
create index on public.mold_parts (mold_id, sort);

-- 도면·문서 (파일 자체는 Storage 'documents' 버킷)
create table public.documents (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  mold_id           uuid,
  part_id           uuid,
  change_record_id  uuid,        -- M4 변경이력에서 연결
  purchase_order_id uuid,        -- M4 조달에서 연결
  file_name         text not null check (length(trim(file_name)) > 0),
  storage_path      text not null unique,
  mime_type         text,
  size_bytes        bigint not null default 0 check (size_bytes >= 0),
  revision          int not null default 0 check (revision >= 0),
  superseded_by     uuid references public.documents(id) on delete set null,
  note              text,
  uploaded_by       uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  -- 파일 경로는 반드시 자기 회사 폴더 아래 (PRD 8.5: {company_id}/{mold_id}/{uuid}-{파일명})
  check (storage_path like company_id::text || '/%'),
  foreign key (company_id, mold_id) references public.molds(company_id, id) on delete cascade,
  foreign key (company_id, part_id) references public.mold_parts(company_id, id) on delete set null (part_id)
);
create index on public.documents (mold_id, created_at desc);
create index documents_name_trgm on public.documents using gin (file_name extensions.gin_trgm_ops);

-- ============================================================
-- updated_at · 감사로그 트리거
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['orders','molds','mold_finance','mold_parts'] loop
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
  end loop;
  foreach t in array array['orders','molds','mold_finance','mold_parts','documents'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- 감사로그: id 칸이 없는 표(mold_finance)는 mold_id 로 기록
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changes jsonb := '{}'::jsonb;
  k text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k not in ('updated_at') and (v_old -> k) is distinct from (v_new -> k) then
        v_changes := v_changes || jsonb_build_object(k, jsonb_build_array(v_old -> k, v_new -> k));
      end if;
    end loop;
    if v_changes = '{}'::jsonb then
      return new;
    end if;
  elsif tg_op = 'INSERT' then
    v_changes := v_new;
  else
    v_changes := v_old;
  end if;

  insert into public.audit_logs (company_id, table_name, row_id, action, changed_fields, user_id)
  values (
    case when tg_table_name = 'companies' then (v_row ->> 'id')::uuid
         else (v_row ->> 'company_id')::uuid end,
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'mold_id')::uuid,
    lower(tg_op)::public.audit_action,
    v_changes,
    auth.uid()
  );
  return coalesce(new, old);
end $$;

-- ============================================================
-- RLS (PRD 4.2 권한표)
-- ============================================================
alter table public.orders       enable row level security;
alter table public.molds        enable row level security;
alter table public.mold_finance enable row level security;
alter table public.mold_parts   enable row level security;
alter table public.documents    enable row level security;

-- 수주: 관리자·사무·경영자 보기, 관리자·사무 쓰기. 작업자는 못 봄
create policy orders_select on public.orders for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));
create policy orders_write on public.orders for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- 금형 금액: 수주와 같음
create policy mold_finance_select on public.mold_finance for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));
create policy mold_finance_write on public.mold_finance for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- 금형·파트리스트: 소속 회사 전원 보기(금액 없음), 관리자·사무 쓰기
-- (작업자는 M2 에서 '배정된 금형만'으로 좁힌다 — DECISIONS D-011)
create policy molds_select on public.molds for select to authenticated
  using (company_id in (select public.my_company_ids()));
create policy molds_write on public.molds for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

create policy mold_parts_select on public.mold_parts for select to authenticated
  using (company_id in (select public.my_company_ids()));
create policy mold_parts_write on public.mold_parts for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- 문서: 전원 보기, 관리자·사무 올리기·리비전 처리. 지우기는 없음(이력 보존)
create policy documents_select on public.documents for select to authenticated
  using (company_id in (select public.my_company_ids()));
create policy documents_insert on public.documents for insert to authenticated
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));
create policy documents_update on public.documents for update to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- ============================================================
-- 수주 저장 (수주 + 금형 빠른 추가를 한 번에, 실패하면 전부 취소)
-- 호출한 사람 권한으로 실행(security invoker) → RLS 가 그대로 적용된다
-- p_order: {customer_id, order_date, project_name, part_no, part_name, due_date, amount, memo, status}
-- p_molds: [{id?, op_no, die_type, name?, amount}]  — 목록에서 빠진 기존 금형은 '취소' 처리
-- ============================================================
create or replace function public.save_order(p_company_id uuid, p_order_id uuid, p_order jsonb, p_molds jsonb)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id       uuid := p_order_id;
  v_old_due  date;
  v_prefix   text;
  v_m        jsonb;
  v_mold_id  uuid;
  v_keep     uuid[] := '{}';
  v_due      date := (p_order ->> 'due_date')::date;
  v_name     text := trim(coalesce(p_order ->> 'part_name', ''));
begin
  if not public.has_role(p_company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if v_name = '' then raise exception '품명을 입력하세요' using errcode = '22023'; end if;
  if v_due is null then raise exception '납기를 입력하세요' using errcode = '22023'; end if;
  if p_order ->> 'customer_id' is null then raise exception '고객사를 고르세요' using errcode = '22023'; end if;

  if v_id is null then
    insert into public.orders (company_id, order_no, customer_id, order_date, project_name, part_no, part_name,
                               due_date, amount, memo)
    values (p_company_id, public.next_number(p_company_id, 'SO'), (p_order ->> 'customer_id')::uuid,
            coalesce((p_order ->> 'order_date')::date, (now() at time zone 'Asia/Seoul')::date),
            nullif(trim(p_order ->> 'project_name'), ''), nullif(trim(p_order ->> 'part_no'), ''), v_name,
            v_due, coalesce((p_order ->> 'amount')::bigint, 0), nullif(trim(p_order ->> 'memo'), ''))
    returning id into v_id;
  else
    select due_date into v_old_due from public.orders where id = v_id and company_id = p_company_id for update;
    if not found then raise exception '수주를 찾을 수 없습니다' using errcode = '22023'; end if;
    update public.orders set
      customer_id  = (p_order ->> 'customer_id')::uuid,
      order_date   = coalesce((p_order ->> 'order_date')::date, order_date),
      project_name = nullif(trim(p_order ->> 'project_name'), ''),
      part_no      = nullif(trim(p_order ->> 'part_no'), ''),
      part_name    = v_name,
      due_date     = v_due,
      amount       = coalesce((p_order ->> 'amount')::bigint, 0),
      memo         = nullif(trim(p_order ->> 'memo'), ''),
      status       = coalesce((p_order ->> 'status')::public.order_status, status)
    where id = v_id and company_id = p_company_id;
    -- 수주 납기를 바꾸면, 납기가 수주와 같던 금형도 함께 바꾼다
    if v_old_due is distinct from v_due then
      update public.molds set due_date = v_due
      where order_id = v_id and company_id = p_company_id and due_date = v_old_due and status <> 'cancelled';
    end if;
  end if;

  select mold_no_prefix into v_prefix from public.companies where id = p_company_id;

  for v_m in select * from jsonb_array_elements(coalesce(p_molds, '[]'::jsonb)) loop
    v_mold_id := nullif(v_m ->> 'id', '')::uuid;
    if v_mold_id is null then
      insert into public.molds (company_id, order_id, mold_no, op_no, die_type, name, due_date)
      values (p_company_id, v_id, public.next_number(p_company_id, v_prefix),
              nullif(upper(trim(v_m ->> 'op_no')), ''),
              coalesce(nullif(v_m ->> 'die_type', '')::public.die_type, 'other'),
              coalesce(nullif(trim(v_m ->> 'name'), ''), v_name), v_due)
      returning id into v_mold_id;
      insert into public.mold_finance (mold_id, company_id, contract_amount)
      values (v_mold_id, p_company_id, coalesce((v_m ->> 'amount')::bigint, 0));
    else
      update public.molds set
        op_no    = nullif(upper(trim(v_m ->> 'op_no')), ''),
        die_type = coalesce(nullif(v_m ->> 'die_type', '')::public.die_type, die_type),
        name     = coalesce(nullif(trim(v_m ->> 'name'), ''), name)
      where id = v_mold_id and order_id = v_id and company_id = p_company_id;
      if not found then raise exception '금형을 찾을 수 없습니다' using errcode = '22023'; end if;
      insert into public.mold_finance (mold_id, company_id, contract_amount)
      values (v_mold_id, p_company_id, coalesce((v_m ->> 'amount')::bigint, 0))
      on conflict (mold_id) do update set contract_amount = excluded.contract_amount;
    end if;
    v_keep := v_keep || v_mold_id;
  end loop;

  -- 표에서 지운 기존 금형은 지우지 않고 '취소' (PRD 3장 8번)
  if p_order_id is not null then
    update public.molds set status = 'cancelled'
    where order_id = v_id and company_id = p_company_id and status <> 'cancelled' and not (id = any(v_keep));
  end if;

  return v_id;
end $$;

-- 수주에 금형 1개 추가 (금형 목록의 [+ 금형 등록])
create or replace function public.add_mold(p_order_id uuid, p_mold jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_o public.orders; v_prefix text; v_id uuid;
begin
  select * into v_o from public.orders where id = p_order_id;
  if not found or not public.has_role(v_o.company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  select mold_no_prefix into v_prefix from public.companies where id = v_o.company_id;
  insert into public.molds (company_id, order_id, mold_no, op_no, die_type, name, due_date)
  values (v_o.company_id, v_o.id, public.next_number(v_o.company_id, v_prefix),
          nullif(upper(trim(p_mold ->> 'op_no')), ''),
          coalesce(nullif(p_mold ->> 'die_type', '')::public.die_type, 'other'),
          coalesce(nullif(trim(p_mold ->> 'name'), ''), v_o.part_name),
          coalesce(nullif(p_mold ->> 'due_date', '')::date, v_o.due_date))
  returning id into v_id;
  insert into public.mold_finance (mold_id, company_id, contract_amount)
  values (v_id, v_o.company_id, coalesce((p_mold ->> 'amount')::bigint, 0));
  return v_id;
end $$;

-- 유사 금형 복제: 기본정보·파트리스트 복사, 실적·금액·도면은 복사하지 않음 (PRD F1-9)
-- (공정은 M2 에서 mold_tasks 가 생기면 함께 복사)
create or replace function public.clone_mold(p_mold_id uuid, p_order_id uuid default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_src public.molds; v_prefix text; v_id uuid; v_order uuid; v_due date;
begin
  select * into v_src from public.molds where id = p_mold_id;
  if not found or not public.has_role(v_src.company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  v_order := coalesce(p_order_id, v_src.order_id);
  select due_date into v_due from public.orders where id = v_order and company_id = v_src.company_id;
  if not found then raise exception '수주를 찾을 수 없습니다' using errcode = '22023'; end if;
  select mold_no_prefix into v_prefix from public.companies where id = v_src.company_id;

  insert into public.molds (company_id, order_id, mold_no, op_no, die_type, name, size_text, weight_kg, material,
                            manager_user_id, due_date, cloned_from, memo)
  values (v_src.company_id, v_order, public.next_number(v_src.company_id, v_prefix), v_src.op_no, v_src.die_type,
          v_src.name, v_src.size_text, v_src.weight_kg, v_src.material, v_src.manager_user_id,
          case when v_order = v_src.order_id then v_src.due_date else v_due end, v_src.id, v_src.memo)
  returning id into v_id;

  insert into public.mold_finance (mold_id, company_id, contract_amount, target_cost)
  select v_id, v_src.company_id, 0, f.target_cost from public.mold_finance f where f.mold_id = v_src.id;
  if not found then
    insert into public.mold_finance (mold_id, company_id) values (v_id, v_src.company_id);
  end if;

  insert into public.mold_parts (company_id, mold_id, part_no, name, material, spec, qty, source, sort)
  select company_id, v_id, part_no, name, material, spec, qty, source, sort
  from public.mold_parts where mold_id = v_src.id order by sort;

  return v_id;
end $$;

-- 파트리스트 한 번에 저장 (엑셀 붙여넣기 30행 등)
-- p_rows: [{id?, part_no, name, material, spec, qty, source, status}] — 목록에서 빠진 행은 삭제
create or replace function public.save_mold_parts(p_mold_id uuid, p_rows jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare v_company uuid; v_r jsonb; v_i int := 0; v_id uuid; v_keep uuid[] := '{}';
begin
  select company_id into v_company from public.molds where id = p_mold_id;
  if v_company is null or not public.has_role(v_company, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  for v_r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    if trim(coalesce(v_r ->> 'name', '')) = '' then continue; end if;
    v_i := v_i + 1;
    v_id := nullif(v_r ->> 'id', '')::uuid;
    if v_id is null then
      insert into public.mold_parts (company_id, mold_id, part_no, name, material, spec, qty, source, status, sort)
      values (v_company, p_mold_id, nullif(trim(v_r ->> 'part_no'), ''), trim(v_r ->> 'name'),
              nullif(trim(v_r ->> 'material'), ''), nullif(trim(v_r ->> 'spec'), ''),
              coalesce(nullif(v_r ->> 'qty', '')::numeric, 1),
              coalesce(nullif(v_r ->> 'source', '')::public.part_source, 'make'),
              coalesce(nullif(v_r ->> 'status', '')::public.part_status, 'waiting'), v_i)
      returning id into v_id;
    else
      update public.mold_parts set
        part_no = nullif(trim(v_r ->> 'part_no'), ''), name = trim(v_r ->> 'name'),
        material = nullif(trim(v_r ->> 'material'), ''), spec = nullif(trim(v_r ->> 'spec'), ''),
        qty = coalesce(nullif(v_r ->> 'qty', '')::numeric, 1),
        source = coalesce(nullif(v_r ->> 'source', '')::public.part_source, source),
        status = coalesce(nullif(v_r ->> 'status', '')::public.part_status, status),
        sort = v_i
      where id = v_id and mold_id = p_mold_id;
      if not found then raise exception '부품을 찾을 수 없습니다' using errcode = '22023'; end if;
    end if;
    v_keep := v_keep || v_id;
  end loop;
  delete from public.mold_parts where mold_id = p_mold_id and not (id = any(v_keep));
  return v_i;
end $$;

-- ============================================================
-- 공정 템플릿 편집 (S33): 단계 전체를 한 번에 저장
-- p_steps: [{id?, process_id, default_equipment_type, std_minutes, gap_days, is_outsourced}] — 빠진 단계는 삭제
-- ============================================================
create or replace function public.save_template(p_template_id uuid, p_name text, p_die_type public.die_type, p_steps jsonb)
returns void
language plpgsql security invoker set search_path = public as $$
declare v_company uuid; v_s jsonb; v_i int := 0; v_id uuid; v_keep uuid[] := '{}';
begin
  select company_id into v_company from public.process_templates where id = p_template_id;
  if v_company is null or not public.has_role(v_company, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if trim(coalesce(p_name, '')) = '' then raise exception '템플릿 이름을 입력하세요' using errcode = '22023'; end if;
  update public.process_templates set name = trim(p_name), die_type = p_die_type where id = p_template_id;

  for v_s in select * from jsonb_array_elements(coalesce(p_steps, '[]'::jsonb)) loop
    v_i := v_i + 1;
    v_id := nullif(v_s ->> 'id', '')::uuid;
    if not exists (select 1 from public.processes where id = (v_s ->> 'process_id')::uuid and company_id = v_company) then
      raise exception '공정을 골라 주세요' using errcode = '22023';
    end if;
    if v_id is null then
      insert into public.process_template_steps (company_id, template_id, seq, process_id, default_equipment_type,
                                                 std_minutes, gap_days, is_outsourced)
      values (v_company, p_template_id, v_i * 10, (v_s ->> 'process_id')::uuid,
              nullif(v_s ->> 'default_equipment_type', '')::public.equipment_type,
              greatest(0, coalesce((v_s ->> 'std_minutes')::int, 0)),
              greatest(0, coalesce((v_s ->> 'gap_days')::numeric, 0)),
              coalesce((v_s ->> 'is_outsourced')::boolean, false))
      returning id into v_id;
    else
      update public.process_template_steps set
        seq = v_i * 10, process_id = (v_s ->> 'process_id')::uuid,
        default_equipment_type = nullif(v_s ->> 'default_equipment_type', '')::public.equipment_type,
        std_minutes = greatest(0, coalesce((v_s ->> 'std_minutes')::int, 0)),
        gap_days = greatest(0, coalesce((v_s ->> 'gap_days')::numeric, 0)),
        is_outsourced = coalesce((v_s ->> 'is_outsourced')::boolean, false)
      where id = v_id and template_id = p_template_id;
      if not found then raise exception '단계를 찾을 수 없습니다' using errcode = '22023'; end if;
    end if;
    v_keep := v_keep || v_id;
  end loop;
  delete from public.process_template_steps where template_id = p_template_id and not (id = any(v_keep));
end $$;

-- 템플릿 복제 (S33 [복제])
create or replace function public.copy_template(p_template_id uuid, p_name text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_src public.process_templates; v_id uuid;
begin
  select * into v_src from public.process_templates where id = p_template_id;
  if not found or not public.has_role(v_src.company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  insert into public.process_templates (company_id, name, die_type, description)
  values (v_src.company_id, coalesce(nullif(trim(p_name), ''), v_src.name || ' (복사)'), v_src.die_type, v_src.description)
  returning id into v_id;
  insert into public.process_template_steps (company_id, template_id, seq, process_id, default_equipment_type,
                                             std_minutes, gap_days, is_outsourced)
  select company_id, v_id, seq, process_id, default_equipment_type, std_minutes, gap_days, is_outsourced
  from public.process_template_steps where template_id = p_template_id;
  return v_id;
end $$;

-- ============================================================
-- 권한 부여
-- ============================================================
revoke all on public.orders, public.molds, public.mold_finance, public.mold_parts, public.documents from anon;
grant select, insert, update, delete on public.orders, public.molds, public.mold_finance, public.mold_parts,
  public.documents to authenticated;
grant all on public.orders, public.molds, public.mold_finance, public.mold_parts, public.documents to service_role;

revoke execute on function public.save_order(uuid, uuid, jsonb, jsonb), public.add_mold(uuid, jsonb),
  public.clone_mold(uuid, uuid), public.save_mold_parts(uuid, jsonb),
  public.save_template(uuid, text, public.die_type, jsonb), public.copy_template(uuid, text) from public, anon;
grant execute on function public.save_order(uuid, uuid, jsonb, jsonb), public.add_mold(uuid, jsonb),
  public.clone_mold(uuid, uuid), public.save_mold_parts(uuid, jsonb),
  public.save_template(uuid, text, public.die_type, jsonb), public.copy_template(uuid, text)
  to authenticated, service_role;

-- ============================================================
-- 파일 저장소: 'documents' 버킷 (비공개). 올리기·내려받기는 서버가 발급한 서명 주소로만 한다.
-- (Supabase 에서만 실행됨. 로컬 테스트 DB 에는 storage 스키마가 없어 건너뛴다)
-- ============================================================
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
    on conflict (id) do nothing;
  end if;
end $$;
