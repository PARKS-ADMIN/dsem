-- ============================================================
-- M0 기반: 회사·사람·기준정보·감사로그·권한(RLS)
-- PRD 4장(권한), 8장(데이터 구조) 기준
-- ============================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ───────── 열거형 ─────────
create type public.member_role   as enum ('admin','manager','executive','worker');
create type public.member_status as enum ('pending','active','rejected','disabled');
create type public.equipment_type as enum
  ('mct','cnc_lathe','wire_edm','sinker_edm','grinder','laser','press_tryout','drill','other');
create type public.equipment_status as enum ('running','idle','stopped','off');
create type public.status_source as enum ('work_log','api','manual');
create type public.process_stage as enum
  ('design','material','machining','heat_treat','assembly','tryout','rework','inspection','delivery');
create type public.die_type as enum
  ('draw','trim_pierce','flange_bend','restrike','progressive','transfer','other');
create type public.rate_target as enum ('company','process','equipment');
create type public.audit_action as enum ('insert','update','delete');

-- ───────── 공통: updated_at 트리거 ─────────
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ============================================================
-- 회사·사람
-- ============================================================
create table public.companies (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) > 0),
  biz_no            text,
  logo_path         text,
  mold_no_prefix    text not null default 'DS',
  work_start        time not null default '08:30',
  work_end          time not null default '17:30',
  lunch_start       time not null default '12:00',
  lunch_end         time not null default '13:00',
  work_days         int[] not null default '{1,2,3,4,5}',
  target_cost_ratio numeric(4,3) not null default 0.800,
  due_buffer_days   int not null default 2,
  plan              text not null default 'free',
  onboarding_done   boolean not null default false,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  updated_at        timestamptz not null default now()
);

create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  name            text not null default '',
  email           text,
  phone           text,
  last_company_id uuid references public.companies(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table public.memberships (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        public.member_role not null default 'worker',
  status      public.member_status not null default 'pending',
  approved_by uuid,
  approved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (company_id, user_id)
);
create index on public.memberships (user_id, status);

create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  code        text not null unique,
  role        public.member_role not null default 'worker',
  expires_at  timestamptz not null,
  max_uses    int not null default 50,
  used_count  int not null default 0,
  created_at  timestamptz not null default now(),
  created_by  uuid
);

create table public.workers (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  name               text not null check (length(trim(name)) > 0),
  employee_no        text,
  user_id            uuid references auth.users(id) on delete set null,
  default_process_id uuid,
  active             boolean not null default true,
  sort               int not null default 0,
  created_at         timestamptz not null default now(),
  created_by         uuid,
  updated_at         timestamptz not null default now()
);
create index on public.workers (company_id, active);

-- PIN 해시는 별도 테이블에 두고 어떤 역할도 직접 읽지 못하게 한다(정책 없음)
create table public.worker_pins (
  worker_id  uuid primary key references public.workers(id) on delete cascade,
  pin_hash   text not null,
  failed_count int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table public.kiosk_devices (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  name          text not null,
  token_hash    text not null unique,
  registered_by uuid,
  last_seen_at  timestamptz,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

create table public.number_sequences (
  company_id uuid not null references public.companies(id) on delete cascade,
  prefix     text not null,
  yymm       text not null,
  last_no    int not null default 0,
  primary key (company_id, prefix, yymm)
);

-- ============================================================
-- 기준정보
-- ============================================================
create table public.partners (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  is_customer   boolean not null default false,
  is_supplier   boolean not null default false,
  is_outsourcer boolean not null default false,
  biz_no        text,
  contact_name  text,
  phone         text,
  email         text,
  address       text,
  memo          text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  updated_at    timestamptz not null default now()
);
create index on public.partners (company_id, active);
create index partners_name_trgm on public.partners using gin (name extensions.gin_trgm_ops);

create table public.equipment (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  code              text not null,
  name              text not null check (length(trim(name)) > 0),
  type              public.equipment_type not null default 'other',
  maker             text,
  model             text,
  installed_on      date,
  status            public.equipment_status not null default 'off',
  status_reason_id  uuid,
  status_changed_at timestamptz,
  status_source     public.status_source,
  active            boolean not null default true,
  sort              int not null default 0,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  updated_at        timestamptz not null default now(),
  unique (company_id, code)
);
create index equipment_name_trgm on public.equipment using gin (name extensions.gin_trgm_ops);

create table public.processes (
  id                     uuid primary key default gen_random_uuid(),
  company_id             uuid not null references public.companies(id) on delete cascade,
  code                   text not null,
  name                   text not null,
  stage                  public.process_stage not null,
  default_equipment_type public.equipment_type,
  is_outsourced_default  boolean not null default false,
  active                 boolean not null default true,
  sort                   int not null default 0,
  created_at             timestamptz not null default now(),
  created_by             uuid,
  updated_at             timestamptz not null default now(),
  unique (company_id, code)
);

alter table public.workers
  add constraint workers_default_process_fk
  foreign key (default_process_id) references public.processes(id) on delete set null;

create table public.process_templates (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null,
  die_type    public.die_type not null default 'other',
  description text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now()
);

create table public.process_template_steps (
  id                     uuid primary key default gen_random_uuid(),
  company_id             uuid not null references public.companies(id) on delete cascade,
  template_id            uuid not null references public.process_templates(id) on delete cascade,
  seq                    int not null,
  process_id             uuid not null references public.processes(id) on delete restrict,
  default_equipment_type public.equipment_type,
  std_minutes            int not null default 480 check (std_minutes >= 0),
  gap_days               numeric(5,1) not null default 0 check (gap_days >= 0),
  is_outsourced          boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index on public.process_template_steps (template_id, seq);

create table public.labor_rates (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  target_type    public.rate_target not null,
  target_id      uuid,
  rate_per_hour  bigint not null check (rate_per_hour >= 0),
  effective_from date not null default current_date,
  created_at     timestamptz not null default now(),
  created_by     uuid,
  check ((target_type = 'company' and target_id is null) or (target_type <> 'company' and target_id is not null))
);
create index on public.labor_rates (company_id, target_type, target_id, effective_from desc);

create table public.downtime_reasons (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name       text not null,
  sort       int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.defect_types (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name       text not null,
  sort       int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 감사로그·알림
-- ============================================================
create table public.audit_logs (
  id             bigserial primary key,
  company_id     uuid,
  table_name     text not null,
  row_id         uuid,
  action         public.audit_action not null,
  changed_fields jsonb not null default '{}'::jsonb,
  user_id        uuid,
  worker_id      uuid,
  at             timestamptz not null default now()
);
create index on public.audit_logs (company_id, at desc);
create index on public.audit_logs (table_name, row_id);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, read_at, created_at desc);

-- ============================================================
-- updated_at 트리거
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['companies','profiles','memberships','workers','partners','equipment',
                           'processes','process_templates','process_template_steps']
  loop
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ============================================================
-- 권한 도우미 함수 (RLS 재귀를 피하려고 security definer)
-- ============================================================
create or replace function public.my_company_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select company_id from public.memberships
  where user_id = auth.uid() and status = 'active'
$$;

create or replace function public.my_role(p_company_id uuid) returns public.member_role
language sql stable security definer set search_path = public as $$
  select role from public.memberships
  where user_id = auth.uid() and company_id = p_company_id and status = 'active'
$$;

create or replace function public.has_role(p_company_id uuid, p_roles public.member_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(p_company_id) = any(p_roles), false)
$$;

-- ============================================================
-- 감사로그 트리거 (PRD F6-5)
-- ============================================================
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
    (v_row ->> 'id')::uuid,
    lower(tg_op)::public.audit_action,
    v_changes,
    auth.uid()
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['companies','memberships','workers','partners','equipment','processes',
                           'process_templates','process_template_steps','labor_rates',
                           'downtime_reasons','defect_types','invites','kiosk_devices']
  loop
    execute format('create trigger audit after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- ============================================================
-- 새 사용자 → profiles 자동 생성
-- ============================================================
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- 회사 기본 데이터 (PRD 8.6)
-- ============================================================
create or replace function public.seed_company_defaults(p_company_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  p record;
  v_tpl uuid;
  v_seq int;
  v_code text;
  v_proc uuid;
  tpl record;
begin
  -- 공정 마스터
  for p in
    select * from (values
      ( 1,'P01','공법검토',          'design'::process_stage,     null::equipment_type, false),
      ( 2,'P02','3D 금형설계',       'design',     null,            false),
      ( 3,'P03','2D 상세설계',       'design',     null,            false),
      ( 4,'P04','소재 발주·입고',    'material',   null,            false),
      ( 5,'P05','황삭(MCT)',         'machining',  'mct',           false),
      ( 6,'P06','열처리',            'heat_treat', null,            true),
      ( 7,'P07','정삭(MCT·5축)',     'machining',  'mct',           false),
      ( 8,'P08','와이어컷',          'machining',  'wire_edm',      false),
      ( 9,'P09','방전',              'machining',  'sinker_edm',    false),
      (10,'P10','연삭',              'machining',  'grinder',       false),
      (11,'P11','사상·조립',         'assembly',   null,            false),
      (12,'P12','T/O(트라이아웃)',   'tryout',     'press_tryout',  false),
      (13,'P13','수정',              'rework',     null,            false),
      (14,'P14','측정·검사',         'inspection', null,            false),
      (15,'P15','납품',              'delivery',   null,            false)
    ) as v(sort, code, name, stage, eq, outsourced)
  loop
    insert into public.processes (company_id, code, name, stage, default_equipment_type, is_outsourced_default, sort)
    values (p_company_id, p.code, p.name, p.stage, p.eq, p.outsourced, p.sort)
    on conflict (company_id, code) do nothing;
  end loop;

  -- 템플릿 4개 (표준시간은 예시값 480분 — 설정 마법사에서 회사가 고친다)
  for tpl in
    select * from (values
      ('드로우 금형',        'draw'::die_type,        array['P01','P02','P03','P04','P05','P06','P07','P11','P12','P13','P14','P15']),
      ('트림·피어스 금형',   'trim_pierce',           array['P01','P02','P03','P04','P05','P06','P07','P08','P10','P11','P12','P13','P14','P15']),
      ('플랜지·벤딩 금형',   'flange_bend',           array['P01','P02','P03','P04','P05','P06','P07','P10','P11','P12','P13','P14','P15']),
      ('프로그레시브 금형',  'progressive',           array['P01','P02','P03','P04','P05','P06','P07','P08','P09','P10','P11','P12','P13','P14','P15'])
    ) as v(name, die, codes)
  loop
    if exists (select 1 from public.process_templates where company_id = p_company_id and name = tpl.name) then
      continue;
    end if;
    insert into public.process_templates (company_id, name, die_type, description)
    values (p_company_id, tpl.name, tpl.die, '기본 템플릿 — 표준시간은 예시값입니다')
    returning id into v_tpl;

    v_seq := 0;
    foreach v_code in array tpl.codes loop
      v_seq := v_seq + 10;
      select id into v_proc from public.processes where company_id = p_company_id and code = v_code;
      insert into public.process_template_steps
        (company_id, template_id, seq, process_id, default_equipment_type, std_minutes, is_outsourced)
      select p_company_id, v_tpl, v_seq, pr.id, pr.default_equipment_type, 480, pr.is_outsourced_default
      from public.processes pr where pr.id = v_proc;
    end loop;
  end loop;

  -- 불량유형·비가동 사유
  insert into public.defect_types (company_id, name, sort)
  select p_company_id, n, s from unnest(array['치수 불량','형상 불량','표면 불량','가공 실수','도면 오류','소재 불량','기타'])
    with ordinality as t(n, s)
  where not exists (select 1 from public.defect_types where company_id = p_company_id);

  insert into public.downtime_reasons (company_id, name, sort)
  select p_company_id, n, s from unnest(array['고장','자재대기','도면대기','셋업·준비','점검','기타'])
    with ordinality as t(n, s)
  where not exists (select 1 from public.downtime_reasons where company_id = p_company_id);
end $$;

-- ============================================================
-- 회사 만들기 / 초대 / 합류 / 승인 (RPC)
-- ============================================================
create or replace function public.create_company(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다' using errcode = '28000';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception '회사명을 입력하세요' using errcode = '22023';
  end if;

  insert into public.companies (name, created_by) values (trim(p_name), auth.uid()) returning id into v_id;
  insert into public.memberships (company_id, user_id, role, status, approved_by, approved_at)
  values (v_id, auth.uid(), 'admin', 'active', auth.uid(), now());
  perform public.seed_company_defaults(v_id);
  update public.profiles set last_company_id = v_id where id = auth.uid();
  return v_id;
end $$;

create or replace function public.create_invite(p_company_id uuid, p_role public.member_role default 'worker',
                                                p_days int default 7) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if not public.has_role(p_company_id, array['admin']::member_role[]) then
    raise exception '관리자만 초대코드를 만들 수 있습니다' using errcode = '42501';
  end if;
  loop
    -- 헷갈리는 글자(0,O,1,I) 제외 8자리
    v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (floor(random()*32)+1)::int, 1), '')
               from generate_series(1,8));
    exit when not exists (select 1 from public.invites where code = v_code);
  end loop;
  insert into public.invites (company_id, code, role, expires_at, created_by)
  values (p_company_id, v_code, p_role, now() + make_interval(days => greatest(1, least(p_days, 90))), auth.uid());
  return v_code;
end $$;

create or replace function public.join_company(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_inv public.invites;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다' using errcode = '28000';
  end if;
  select * into v_inv from public.invites where code = upper(trim(p_code)) for update;
  if not found or v_inv.expires_at < now() or v_inv.used_count >= v_inv.max_uses then
    raise exception '초대코드가 맞지 않거나 만료되었습니다' using errcode = '22023';
  end if;

  insert into public.memberships (company_id, user_id, role, status)
  values (v_inv.company_id, auth.uid(), v_inv.role, 'pending')
  on conflict (company_id, user_id) do nothing;
  update public.invites set used_count = used_count + 1 where id = v_inv.id;
  update public.profiles set last_company_id = v_inv.company_id where id = auth.uid();

  -- 관리자에게 알림
  insert into public.notifications (company_id, user_id, type, title, link)
  select v_inv.company_id, m.user_id, 'join_request',
         coalesce((select nullif(name,'') from public.profiles where id = auth.uid()), '새 사용자') || '님이 가입 승인을 기다립니다',
         '/settings/users'
  from public.memberships m
  where m.company_id = v_inv.company_id and m.role = 'admin' and m.status = 'active';

  return v_inv.company_id;
end $$;

-- 마지막 관리자 보호
create or replace function public.guard_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and old.status = 'active'
     and (new.role <> 'admin' or new.status <> 'active')
     and not exists (select 1 from public.memberships
                     where company_id = old.company_id and role = 'admin' and status = 'active' and id <> old.id) then
    raise exception '마지막 관리자는 역할을 바꾸거나 비활성화할 수 없습니다' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger guard_last_admin before update on public.memberships
  for each row execute function public.guard_last_admin();

create or replace function public.set_member(p_membership_id uuid, p_role public.member_role,
                                             p_status public.member_status) returns void
language plpgsql security definer set search_path = public as $$
declare v_m public.memberships;
begin
  select * into v_m from public.memberships where id = p_membership_id;
  if not found or not public.has_role(v_m.company_id, array['admin']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  update public.memberships
     set role = p_role,
         status = p_status,
         approved_by = case when v_m.status = 'pending' and p_status = 'active' then auth.uid() else approved_by end,
         approved_at = case when v_m.status = 'pending' and p_status = 'active' then now() else approved_at end
   where id = p_membership_id;
end $$;

create or replace function public.switch_company(p_company_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.memberships where user_id = auth.uid() and company_id = p_company_id) then
    raise exception '소속되지 않은 회사입니다' using errcode = '42501';
  end if;
  update public.profiles set last_company_id = p_company_id where id = auth.uid();
end $$;

-- 작업자 PIN (4자리 숫자, bcrypt)
create or replace function public.set_worker_pin(p_worker_id uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_company uuid;
begin
  select company_id into v_company from public.workers where id = p_worker_id;
  if v_company is null or not public.has_role(v_company, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if p_pin !~ '^[0-9]{4}$' then
    raise exception 'PIN은 숫자 4자리입니다' using errcode = '22023';
  end if;
  insert into public.worker_pins (worker_id, pin_hash, failed_count, locked_until, updated_at)
  values (p_worker_id, extensions.crypt(p_pin, extensions.gen_salt('bf')), 0, null, now())
  on conflict (worker_id) do update
    set pin_hash = excluded.pin_hash, failed_count = 0, locked_until = null, updated_at = now();
end $$;

-- PIN 이 설정된 작업자 목록 (해시는 돌려주지 않음)
create or replace function public.workers_with_pin(p_company_id uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select wp.worker_id from public.worker_pins wp
  join public.workers w on w.id = wp.worker_id
  where w.company_id = p_company_id
    and public.has_role(p_company_id, array['admin','manager']::member_role[])
$$;

-- 현장 단말 서버(서비스 키)만 호출: PIN 확인 + 3회 실패 시 30초 잠금
create or replace function public.verify_worker_pin(p_company_id uuid, p_worker_id uuid, p_pin text)
returns text  -- 'ok' | 'wrong' | 'locked' | 'no_pin'
language plpgsql security definer set search_path = public, extensions as $$
declare v_pin public.worker_pins;
begin
  if not exists (select 1 from public.workers where id = p_worker_id and company_id = p_company_id and active) then
    return 'wrong';
  end if;
  select * into v_pin from public.worker_pins where worker_id = p_worker_id for update;
  if not found then return 'no_pin'; end if;
  if v_pin.locked_until is not null and v_pin.locked_until > now() then return 'locked'; end if;
  if v_pin.pin_hash = extensions.crypt(p_pin, v_pin.pin_hash) then
    update public.worker_pins set failed_count = 0, locked_until = null where worker_id = p_worker_id;
    return 'ok';
  end if;
  update public.worker_pins
     set failed_count = failed_count + 1,
         locked_until = case when failed_count + 1 >= 3 then now() + interval '30 seconds' else null end
   where worker_id = p_worker_id;
  return case when v_pin.failed_count + 1 >= 3 then 'locked' else 'wrong' end;
end $$;

-- 자동 번호 (SO-2612-001 등)
create or replace function public.next_number(p_company_id uuid, p_prefix text) returns text
language plpgsql security definer set search_path = public as $$
declare v_yymm text := to_char(now() at time zone 'Asia/Seoul', 'YYMM'); v_no int;
begin
  if p_company_id not in (select public.my_company_ids()) and auth.role() <> 'service_role' then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  insert into public.number_sequences (company_id, prefix, yymm, last_no)
  values (p_company_id, p_prefix, v_yymm, 1)
  on conflict (company_id, prefix, yymm) do update set last_no = number_sequences.last_no + 1
  returning last_no into v_no;
  return p_prefix || '-' || v_yymm || '-' || lpad(v_no::text, 3, '0');
end $$;

-- ============================================================
-- RLS
-- ============================================================
alter table public.companies              enable row level security;
alter table public.profiles               enable row level security;
alter table public.memberships            enable row level security;
alter table public.invites                enable row level security;
alter table public.workers                enable row level security;
alter table public.worker_pins            enable row level security;
alter table public.kiosk_devices          enable row level security;
alter table public.number_sequences       enable row level security;
alter table public.partners               enable row level security;
alter table public.equipment              enable row level security;
alter table public.processes              enable row level security;
alter table public.process_templates      enable row level security;
alter table public.process_template_steps enable row level security;
alter table public.labor_rates            enable row level security;
alter table public.downtime_reasons       enable row level security;
alter table public.defect_types           enable row level security;
alter table public.audit_logs             enable row level security;
alter table public.notifications          enable row level security;

-- 회사: 소속 회사만 보기, 관리자만 수정
create policy companies_select on public.companies for select to authenticated
  using (id in (select public.my_company_ids())
         or id in (select company_id from public.memberships where user_id = auth.uid()));
create policy companies_update on public.companies for update to authenticated
  using (public.has_role(id, array['admin']::member_role[]))
  with check (public.has_role(id, array['admin']::member_role[]));

-- 프로필: 나 + 같은 회사 사람(승인 대기자 포함)
create or replace function public.my_colleague_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct m.user_id from public.memberships m
  where m.company_id in (select public.my_company_ids())
$$;
grant execute on function public.my_colleague_ids() to authenticated;

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or id in (select public.my_colleague_ids()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- 소속: 내 것 + (관리자는) 회사 전체
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.has_role(company_id, array['admin','manager']::member_role[]));

-- 초대코드: 관리자만 보기 (만들기는 RPC)
create policy invites_select on public.invites for select to authenticated
  using (public.has_role(company_id, array['admin']::member_role[]));
create policy invites_update on public.invites for update to authenticated
  using (public.has_role(company_id, array['admin']::member_role[]));

-- 현장 단말: 관리자만
create policy kiosk_admin on public.kiosk_devices for all to authenticated
  using (public.has_role(company_id, array['admin']::member_role[]))
  with check (public.has_role(company_id, array['admin']::member_role[]));

-- 기준정보: 소속 회사 전원 보기, 관리자·사무만 쓰기
do $$
declare t text;
begin
  foreach t in array array['workers','partners','equipment','processes','process_templates',
                           'process_template_steps','downtime_reasons','defect_types']
  loop
    execute format('create policy %1$s_select on public.%1$I for select to authenticated
                    using (company_id in (select public.my_company_ids()))', t);
    execute format('create policy %1$s_write on public.%1$I for all to authenticated
                    using (public.has_role(company_id, array[''admin'',''manager'']::public.member_role[]))
                    with check (public.has_role(company_id, array[''admin'',''manager'']::public.member_role[]))', t);
  end loop;
end $$;

-- 거래처는 작업자에게 숨김(금액·거래 정보와 붙어 있으므로)
drop policy partners_select on public.partners;
create policy partners_select on public.partners for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));

-- 임률: 작업자 열람 불가
create policy labor_rates_select on public.labor_rates for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));
create policy labor_rates_write on public.labor_rates for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- 감사로그: 관리자·사무·경영자 보기 (쓰기는 트리거만)
create policy audit_select on public.audit_logs for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));

-- 알림: 내 것만
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- worker_pins, number_sequences: 정책 없음 = 직접 접근 불가 (함수로만)

-- ============================================================
-- 권한 부여 (Supabase 기본값과 같지만 명시)
-- ============================================================
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on public.worker_pins, public.number_sequences from authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.my_company_ids(), public.my_role(uuid), public.has_role(uuid, public.member_role[]),
  public.create_company(text), public.create_invite(uuid, public.member_role, int), public.join_company(text),
  public.set_member(uuid, public.member_role, public.member_status), public.switch_company(uuid),
  public.set_worker_pin(uuid, text), public.next_number(uuid, text), public.workers_with_pin(uuid)
  to authenticated;
-- 서비스 키(서버 전용)는 전부 사용 가능 — verify_worker_pin, seed_company_defaults 는 서비스 키만
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
