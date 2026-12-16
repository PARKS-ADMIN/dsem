-- ============================================================
-- M4 2부 변경이력: 설계변경·고객요청·불량·T/O 지적, 청구 대상, 재작업 공정 연결 (PRD F6, 7.8 S60·S61, 8.2)
-- 현장에서 '불량·재작업'으로 끝내면 변경이력 초안이 자동으로 생긴다 (PRD 7.5 S41).
-- 이 파일은 M4 1부 파일(20261221000001_m4_procurement.sql) 다음에 실행한다. 두 번 실행해도 괜찮다.
-- ============================================================

do $$ begin
  create type public.change_type as enum ('eo','customer_request','defect','tryout_issue','other');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.change_requester as enum ('customer','internal');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.change_status as enum ('open','in_progress','done');
exception when duplicate_object then null; end $$;

create table if not exists public.change_records (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  change_no          text not null,
  mold_id            uuid not null,
  type               public.change_type not null,
  title              text not null check (length(trim(title)) > 0),
  description        text,
  requester          public.change_requester not null default 'internal',
  requested_on       date not null default ((now() at time zone 'Asia/Seoul')::date),
  tryout_round       int check (tryout_round is null or tryout_round between 1 and 99),
  task_id            uuid,                      -- 관련 공정 (불량이 난 공정 등)
  defect_type_id     uuid,                      -- 불량 사유 (불량 통계용)
  revision           text,
  est_minutes        int check (est_minutes is null or est_minutes >= 0),
  est_cost           bigint check (est_cost is null or est_cost >= 0),
  billable           boolean not null default false,
  bill_amount        bigint check (bill_amount is null or bill_amount >= 0),
  billed             boolean not null default false,
  billed_on          date,
  status             public.change_status not null default 'open',
  assignee_user_id   uuid references auth.users(id) on delete set null,
  source_work_log_id uuid,                      -- 작업일보 '불량'에서 자동 생성된 경우
  done_at            timestamptz,
  created_at         timestamptz not null default now(),
  created_by         uuid default auth.uid(),
  updated_at         timestamptz not null default now(),
  unique (company_id, change_no),
  unique (company_id, id),
  check (type = 'tryout_issue' or tryout_round is null),
  check (billable or not billed),
  foreign key (company_id, mold_id)            references public.molds(company_id, id) on delete cascade,
  foreign key (company_id, task_id)            references public.mold_tasks(company_id, id) on delete set null (task_id),
  foreign key (company_id, defect_type_id)     references public.defect_types(company_id, id) on delete set null (defect_type_id),
  foreign key (company_id, source_work_log_id) references public.work_logs(company_id, id) on delete set null (source_work_log_id)
);
create index if not exists change_records_company_idx on public.change_records (company_id, requested_on desc);
create index if not exists change_records_mold_idx on public.change_records (mold_id);
create unique index if not exists change_records_source_log_key on public.change_records (source_work_log_id) where source_work_log_id is not null;

-- 재작업 공정 ↔ 변경 연결 (M2 에서 칸만 만들어 둠)
do $$ begin
  alter table public.mold_tasks add constraint mold_tasks_change_record_fk
    foreign key (company_id, change_record_id) references public.change_records(company_id, id) on delete set null (change_record_id);
exception when duplicate_object then null; end $$;
create index if not exists mold_tasks_change_record_idx on public.mold_tasks (change_record_id) where change_record_id is not null;

drop trigger if exists set_updated_at on public.change_records;
create trigger set_updated_at before update on public.change_records for each row execute function public.set_updated_at();
drop trigger if exists audit on public.change_records;
create trigger audit after insert or update or delete on public.change_records for each row execute function public.audit_row();

-- ============================================================
-- RLS: 관리자·사무 쓰기, 경영자 보기. 작업자는 현장 화면의 '불량' 결과로만 등록(서버·트리거)
-- ============================================================
alter table public.change_records enable row level security;
drop policy if exists change_records_select on public.change_records;
create policy change_records_select on public.change_records for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));
drop policy if exists change_records_write on public.change_records;
create policy change_records_write on public.change_records for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));

grant select, insert, update, delete on public.change_records to authenticated;
grant all on public.change_records to service_role;

-- ============================================================
-- 변경 저장 (새로 만들기·고치기). 번호 CH-YYMM-NNN 자동
-- p: {mold_id, type, title, description, requester, requested_on, tryout_round, task_id, defect_type_id, revision,
--     est_minutes, est_cost, billable, bill_amount, billed, status, assignee_user_id}
-- ============================================================
create or replace function public.save_change_record(p_company_id uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id     uuid := p_id;
  v_type   public.change_type := nullif(p ->> 'type', '')::public.change_type;
  v_mold   uuid := nullif(p ->> 'mold_id', '')::uuid;
  v_task   uuid := nullif(p ->> 'task_id', '')::uuid;
  v_status public.change_status := coalesce(nullif(p ->> 'status', '')::public.change_status, 'open');
  v_bill   boolean := coalesce((p ->> 'billable')::boolean, false);
  v_billed boolean := v_bill and coalesce((p ->> 'billed')::boolean, false);
  v_old    public.change_records;
begin
  if not public.has_role(p_company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if v_mold is null then raise exception '금형을 고르세요' using errcode = '22023'; end if;
  if v_type is null then raise exception '변경 유형을 고르세요' using errcode = '22023'; end if;
  if trim(coalesce(p ->> 'title', '')) = '' then raise exception '제목을 입력하세요' using errcode = '22023'; end if;
  if v_type = 'tryout_issue' and nullif(p ->> 'tryout_round', '') is null then
    raise exception 'T/O 지적은 차수를 입력하세요' using errcode = '22023';
  end if;
  if v_task is not null and not exists (select 1 from public.mold_tasks where id = v_task and mold_id = v_mold and company_id = p_company_id) then
    raise exception '관련 공정이 이 금형 것이 아닙니다' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.change_records (company_id, change_no, mold_id, type, title, requested_on)
    values (p_company_id, public.next_number(p_company_id, 'CH'), v_mold, v_type, trim(p ->> 'title'),
            coalesce(nullif(p ->> 'requested_on', '')::date, (now() at time zone 'Asia/Seoul')::date))
    returning id into v_id;
  else
    select * into v_old from public.change_records where id = v_id and company_id = p_company_id for update;
    if not found then raise exception '변경을 찾을 수 없습니다' using errcode = '22023'; end if;
    if v_old.mold_id <> v_mold and exists (select 1 from public.mold_tasks where change_record_id = v_id) then
      raise exception '재작업 공정이 연결된 변경은 금형을 바꿀 수 없습니다' using errcode = '22023';
    end if;
  end if;

  update public.change_records set
    mold_id          = v_mold,
    type             = v_type,
    title            = trim(p ->> 'title'),
    description      = nullif(trim(p ->> 'description'), ''),
    requester        = coalesce(nullif(p ->> 'requester', '')::public.change_requester, 'internal'),
    requested_on     = coalesce(nullif(p ->> 'requested_on', '')::date, requested_on),
    tryout_round     = case when v_type = 'tryout_issue' then nullif(p ->> 'tryout_round', '')::int end,
    task_id          = v_task,
    defect_type_id   = nullif(p ->> 'defect_type_id', '')::uuid,
    revision         = nullif(trim(p ->> 'revision'), ''),
    est_minutes      = nullif(p ->> 'est_minutes', '')::int,
    est_cost         = nullif(p ->> 'est_cost', '')::bigint,
    billable         = v_bill,
    bill_amount      = case when v_bill then nullif(p ->> 'bill_amount', '')::bigint end,
    billed           = v_billed,
    billed_on        = case when v_billed then coalesce(billed_on, (now() at time zone 'Asia/Seoul')::date) end,
    status           = v_status,
    done_at          = case when v_status = 'done' then coalesce(done_at, now()) end,
    assignee_user_id = nullif(p ->> 'assignee_user_id', '')::uuid
  where id = v_id;
  return v_id;
end $$;

-- ============================================================
-- [재작업 공정 추가]: 금형 공정 맨 뒤에 공정 1개를 만들고 이 변경과 연결. 변경은 '처리중'
-- ============================================================
create or replace function public.add_rework_task(p_change_id uuid, p_process_id uuid, p_minutes int) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_c public.change_records; v_id uuid; v_seq int;
begin
  select * into v_c from public.change_records where id = p_change_id for update;
  if not found or not public.has_role(v_c.company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if v_c.status = 'done' then raise exception '완료된 변경에는 공정을 추가할 수 없습니다' using errcode = '22023'; end if;
  if not exists (select 1 from public.processes where id = p_process_id and company_id = v_c.company_id) then
    raise exception '공정을 고르세요' using errcode = '22023';
  end if;
  select coalesce(max(seq), 0) + 10 into v_seq from public.mold_tasks where mold_id = v_c.mold_id;
  insert into public.mold_tasks (company_id, mold_id, process_id, seq, planned_minutes, change_record_id, note)
  values (v_c.company_id, v_c.mold_id, p_process_id, v_seq, greatest(coalesce(p_minutes, 0), 0), p_change_id, v_c.change_no || ' ' || v_c.title)
  returning id into v_id;
  if v_c.status = 'open' then update public.change_records set status = 'in_progress' where id = p_change_id; end if;
  return v_id;
end $$;

grant execute on function public.save_change_record(uuid, uuid, jsonb), public.add_rework_task(uuid, uuid, int) to authenticated, service_role;

-- ============================================================
-- 작업일보 결과가 '불량'이 되면 변경이력(불량·부적합) 초안을 자동으로 만든다. 작업일보 1건에 1개만.
-- 현장 화면(서비스 키)·PC 수정 어느 쪽이든 같은 규칙.
-- ============================================================
create or replace function public.work_log_defect_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_proc text; v_defect text; v_worker text;
begin
  if new.result is distinct from 'defect' or (tg_op = 'UPDATE' and old.result is not distinct from 'defect') then
    return new;
  end if;
  if exists (select 1 from public.change_records where source_work_log_id = new.id) then return new; end if;
  select p.name into v_proc from public.mold_tasks t join public.processes p on p.id = t.process_id where t.id = new.mold_task_id;
  select name into v_defect from public.defect_types where id = new.defect_type_id;
  select name into v_worker from public.workers where id = new.worker_id;
  insert into public.change_records (company_id, change_no, mold_id, type, title, description, requester, requested_on,
                                     task_id, defect_type_id, source_work_log_id, created_by)
  values (new.company_id, public.next_number(new.company_id, 'CH'), new.mold_id, 'defect',
          '불량: ' || coalesce(v_defect, '기타') || ' (' || coalesce(v_proc, '') || ')',
          nullif(concat_ws(E'\n', '작업자 ' || v_worker, nullif(trim(new.note), '')), ''),
          'internal', (coalesce(new.ended_at, now()) at time zone 'Asia/Seoul')::date,
          new.mold_task_id, new.defect_type_id, new.id, auth.uid());
  return new;
end $$;

drop trigger if exists work_log_defect_change on public.work_logs;
create trigger work_log_defect_change after insert or update of result on public.work_logs
  for each row execute function public.work_log_defect_change();
