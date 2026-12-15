-- ============================================================
-- M2 공정·작업일보: 금형별 공정(작업지시 단위), 작업일보, 일시정지, 설비 비가동
-- PRD 7.4(S31 공정 탭, S32, S34), 7.5(S40~S44), 8.2, 10장
-- 이 파일은 M1 파일(20261216000001_m1_orders_molds.sql) 다음에 한 번만 실행한다.
-- ============================================================

create type public.task_status as enum ('waiting','in_progress','paused','done','cancelled');
create type public.work_result as enum ('done','partial','defect');
create type public.log_source  as enum ('shop','pc','api');

-- 다른 회사 데이터를 연결하지 못하게 (company_id, id) 짝 외래키용
alter table public.processes        add constraint processes_company_id_id_key        unique (company_id, id);
alter table public.equipment        add constraint equipment_company_id_id_key        unique (company_id, id);
alter table public.workers          add constraint workers_company_id_id_key          unique (company_id, id);
alter table public.defect_types     add constraint defect_types_company_id_id_key     unique (company_id, id);
alter table public.downtime_reasons add constraint downtime_reasons_company_id_id_key unique (company_id, id);

-- 계산 캐시를 마지막으로 갱신한 날 (날이 바뀌면 신호등을 다시 계산한다 — D-019)
alter table public.molds add column metrics_date date;

-- 계정이 있는 작업자는 한 회사에 한 명만 연결
create unique index workers_company_user_key on public.workers (company_id, user_id) where user_id is not null;

-- ============================================================
-- 금형별 공정 = 작업지시 단위
-- ============================================================
create table public.mold_tasks (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  mold_id            uuid not null,
  part_id            uuid,
  process_id         uuid not null,
  seq                int not null default 0,
  equipment_id       uuid,
  assignee_worker_id uuid,
  dispatch_date      date,
  planned_start      date,
  planned_end        date,
  planned_minutes    int check (planned_minutes is null or planned_minutes >= 0),
  -- 아래 넷은 작업일보로 갱신되는 캐시 (PRD 10.1)
  actual_start       timestamptz,
  actual_end         timestamptz,
  actual_minutes     int not null default 0,
  status             public.task_status not null default 'waiting',
  is_outsourced      boolean not null default false,
  change_record_id   uuid,               -- M4 변경이력(재작업) 연결
  note               text,
  created_at         timestamptz not null default now(),
  created_by         uuid default auth.uid(),
  updated_at         timestamptz not null default now(),
  unique (company_id, id),
  check (planned_end is null or planned_start is null or planned_end >= planned_start),
  foreign key (company_id, mold_id)            references public.molds(company_id, id) on delete cascade,
  foreign key (company_id, process_id)         references public.processes(company_id, id) on delete restrict,
  foreign key (company_id, part_id)            references public.mold_parts(company_id, id) on delete set null (part_id),
  foreign key (company_id, equipment_id)       references public.equipment(company_id, id) on delete set null (equipment_id),
  foreign key (company_id, assignee_worker_id) references public.workers(company_id, id) on delete set null (assignee_worker_id)
);
create index on public.mold_tasks (mold_id, seq);
create index on public.mold_tasks (company_id, planned_start, planned_end);
create index on public.mold_tasks (company_id, dispatch_date, assignee_worker_id);
create index on public.mold_tasks (equipment_id, planned_start);

-- ============================================================
-- 작업일보
-- ============================================================
create table public.work_logs (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  mold_task_id      uuid not null,
  mold_id           uuid not null,          -- 조회용 중복 저장
  worker_id         uuid not null,
  equipment_id      uuid,
  started_at        timestamptz not null,
  ended_at          timestamptz,
  paused_minutes    int not null default 0 check (paused_minutes >= 0),
  work_minutes      int check (work_minutes is null or work_minutes >= 0),
  result            public.work_result,
  defect_type_id    uuid,
  inspection_values jsonb not null default '[]',
  note              text,
  photo_paths       text[] not null default '{}',
  source            public.log_source not null default 'pc',
  time_edited       boolean not null default false,
  edit_reason       text,
  approved_by       uuid references auth.users(id) on delete set null,
  approved_at       timestamptz,
  client_event_id   uuid unique,            -- 오프라인 재전송 중복 방지
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  unique (company_id, id),
  check (ended_at is null or ended_at >= started_at),
  foreign key (company_id, mold_task_id)   references public.mold_tasks(company_id, id) on delete restrict,
  foreign key (company_id, mold_id)        references public.molds(company_id, id) on delete restrict,
  foreign key (company_id, worker_id)      references public.workers(company_id, id) on delete restrict,
  foreign key (company_id, equipment_id)   references public.equipment(company_id, id) on delete set null (equipment_id),
  foreign key (company_id, defect_type_id) references public.defect_types(company_id, id) on delete set null (defect_type_id)
);
create index on public.work_logs (company_id, started_at);
create index on public.work_logs (mold_task_id);
create index on public.work_logs (mold_id, started_at);
create index on public.work_logs (equipment_id, started_at);
-- 한 작업자는 동시에 진행 중 작업 1개 (PRD S40 규칙)
create unique index work_logs_one_open_per_worker on public.work_logs (worker_id) where ended_at is null;

create table public.work_log_pauses (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  work_log_id uuid not null,
  paused_at   timestamptz not null,
  resumed_at  timestamptz,
  check (resumed_at is null or resumed_at >= paused_at),
  foreign key (company_id, work_log_id) references public.work_logs(company_id, id) on delete cascade
);
create index on public.work_log_pauses (work_log_id);
create unique index work_log_pauses_one_open on public.work_log_pauses (work_log_id) where resumed_at is null;

-- ============================================================
-- 설비 비가동
-- ============================================================
create table public.downtime_events (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  equipment_id uuid not null,
  reason_id    uuid not null,
  worker_id    uuid,
  started_at   timestamptz not null default now(),
  ended_at     timestamptz,
  note         text,
  source       public.log_source not null default 'pc',
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  foreign key (company_id, equipment_id) references public.equipment(company_id, id) on delete restrict,
  foreign key (company_id, reason_id)    references public.downtime_reasons(company_id, id) on delete restrict,
  foreign key (company_id, worker_id)    references public.workers(company_id, id) on delete set null (worker_id)
);
create index on public.downtime_events (company_id, started_at);
create unique index downtime_one_open_per_equipment on public.downtime_events (equipment_id) where ended_at is null;

-- ============================================================
-- 트리거
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['mold_tasks','work_logs','downtime_events'] loop
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- 감사로그: 계산 캐시 칸만 바뀐 경우는 기록하지 않는다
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
      if k not in ('updated_at','progress_pct','expected_finish','signal','metrics_date',
                   'actual_minutes','actual_start','actual_end','last_seen_at')
         and (v_old -> k) is distinct from (v_new -> k) then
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
-- RLS (PRD 4.2)
-- ============================================================
-- 로그인한 사람에게 연결된 작업자 id (개인 폰으로 쓰는 작업자)
create or replace function public.my_worker_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select w.id from public.workers w
  where w.user_id = auth.uid() and w.active
    and w.company_id in (select public.my_company_ids())
$$;

alter table public.mold_tasks      enable row level security;
alter table public.work_logs       enable row level security;
alter table public.work_log_pauses enable row level security;
alter table public.downtime_events enable row level security;

-- 공정: 소속 회사 전원 보기, 관리자·사무 쓰기
create policy mold_tasks_select on public.mold_tasks for select to authenticated
  using (company_id in (select public.my_company_ids()));
create policy mold_tasks_write on public.mold_tasks for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- 작업일보: 관리자·사무·경영자는 전부, 작업자는 자기 것만 보기. 쓰기는 관리자·사무(대리 입력·수정·승인)
-- 현장 화면의 시작·종료는 서버가 작업자를 확인한 뒤 기록한다(서비스 키, PRD 8.5)
create policy work_logs_select on public.work_logs for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[])
         or worker_id in (select public.my_worker_ids()));
create policy work_logs_write on public.work_logs for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

create policy work_log_pauses_select on public.work_log_pauses for select to authenticated
  using (exists (select 1 from public.work_logs l where l.id = work_log_id));
create policy work_log_pauses_write on public.work_log_pauses for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- 비가동: 전원 보기, 관리자·사무 쓰기 (현장 등록은 서버 경유)
create policy downtime_select on public.downtime_events for select to authenticated
  using (company_id in (select public.my_company_ids()));
create policy downtime_write on public.downtime_events for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

-- ============================================================
-- 공정 표 한 번에 저장 (S31 공정·일정 탭)
-- p_rows: [{id?, process_id, part_id?, equipment_id?, planned_start?, planned_end?, planned_minutes?,
--           is_outsourced, status?, note?}]
-- 목록에서 빠진 공정: 작업일보가 없으면 삭제, 있으면 '취소'
-- ============================================================
create or replace function public.save_mold_tasks(p_mold_id uuid, p_rows jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare v_company uuid; v_r jsonb; v_i int := 0; v_id uuid; v_keep uuid[] := '{}';
begin
  select company_id into v_company from public.molds where id = p_mold_id;
  if v_company is null or not public.has_role(v_company, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  for v_r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_i := v_i + 1;
    v_id := nullif(v_r ->> 'id', '')::uuid;
    if nullif(v_r ->> 'process_id', '') is null then
      raise exception '공정을 골라 주세요 (%번째 줄)', v_i using errcode = '22023';
    end if;
    if nullif(v_r ->> 'planned_start', '') is not null and nullif(v_r ->> 'planned_end', '') is not null
       and (v_r ->> 'planned_end')::date < (v_r ->> 'planned_start')::date then
      raise exception '%번째 줄: 종료일이 시작일보다 앞입니다', v_i using errcode = '22023';
    end if;
    if v_id is null then
      insert into public.mold_tasks (company_id, mold_id, seq, process_id, part_id, equipment_id,
                                     planned_start, planned_end, planned_minutes, is_outsourced, status, note)
      values (v_company, p_mold_id, v_i * 10, (v_r ->> 'process_id')::uuid,
              nullif(v_r ->> 'part_id', '')::uuid, nullif(v_r ->> 'equipment_id', '')::uuid,
              nullif(v_r ->> 'planned_start', '')::date, nullif(v_r ->> 'planned_end', '')::date,
              nullif(v_r ->> 'planned_minutes', '')::int,
              coalesce((v_r ->> 'is_outsourced')::boolean, false),
              coalesce(nullif(v_r ->> 'status', '')::public.task_status, 'waiting'),
              nullif(trim(coalesce(v_r ->> 'note', '')), ''))
      returning id into v_id;
    else
      update public.mold_tasks set
        seq = v_i * 10, process_id = (v_r ->> 'process_id')::uuid,
        part_id = nullif(v_r ->> 'part_id', '')::uuid, equipment_id = nullif(v_r ->> 'equipment_id', '')::uuid,
        planned_start = nullif(v_r ->> 'planned_start', '')::date, planned_end = nullif(v_r ->> 'planned_end', '')::date,
        planned_minutes = nullif(v_r ->> 'planned_minutes', '')::int,
        is_outsourced = coalesce((v_r ->> 'is_outsourced')::boolean, false),
        status = coalesce(nullif(v_r ->> 'status', '')::public.task_status, status),
        note = nullif(trim(coalesce(v_r ->> 'note', '')), '')
      where id = v_id and mold_id = p_mold_id;
      if not found then raise exception '공정을 찾을 수 없습니다' using errcode = '22023'; end if;
    end if;
    v_keep := v_keep || v_id;
  end loop;
  update public.mold_tasks t set status = 'cancelled'
   where t.mold_id = p_mold_id and not (t.id = any(v_keep)) and t.status <> 'cancelled'
     and exists (select 1 from public.work_logs l where l.mold_task_id = t.id);
  delete from public.mold_tasks t
   where t.mold_id = p_mold_id and not (t.id = any(v_keep))
     and not exists (select 1 from public.work_logs l where l.mold_task_id = t.id);
  return v_i;
end $$;

-- 금형 복제: 기본정보·파트리스트 + 공정(날짜·배정·실적 없이) 복사 (D-016)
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

  insert into public.mold_tasks (company_id, mold_id, seq, process_id, equipment_id, planned_minutes, is_outsourced, note)
  select company_id, v_id, seq, process_id, equipment_id, planned_minutes, is_outsourced, note
  from public.mold_tasks where mold_id = v_src.id and status <> 'cancelled' order by seq;

  return v_id;
end $$;

-- ============================================================
-- 권한 부여
-- ============================================================
revoke all on public.mold_tasks, public.work_logs, public.work_log_pauses, public.downtime_events from anon;
grant select, insert, update, delete on public.mold_tasks, public.work_logs, public.work_log_pauses,
  public.downtime_events to authenticated;
grant all on public.mold_tasks, public.work_logs, public.work_log_pauses, public.downtime_events to service_role;

revoke execute on function public.save_mold_tasks(uuid, jsonb), public.my_worker_ids() from public, anon;
grant execute on function public.save_mold_tasks(uuid, jsonb), public.my_worker_ids() to authenticated, service_role;
