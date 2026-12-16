-- ============================================================
-- M3 설비·모니터링: 설비 수신 이벤트, API 키, 호출 횟수 제한
-- PRD 7.6(S50·S51, 수신 API), 8.2(equipment_events, api_keys), 10.5(가동률)
-- 이 파일은 M2 파일들 다음에 한 번만 실행한다. (두 번 실행해도 오류 없이 넘어가게 작성)
-- ============================================================

do $$ begin
  create type public.equipment_event_type as enum ('RUN','IDLE','STOP','ALARM','COUNT');
exception when duplicate_object then null; end $$;

-- 설비 수신 API 원본 (나중에 CNC·PLC 수집기가 보낸다)
create table if not exists public.equipment_events (
  id           bigserial primary key,
  company_id   uuid not null references public.companies(id) on delete cascade,
  equipment_id uuid not null,
  event        public.equipment_event_type not null,
  value        text,
  program      text,
  occurred_at  timestamptz not null,
  received_at  timestamptz not null default now(),
  foreign key (company_id, equipment_id) references public.equipment(company_id, id) on delete cascade
);
create index if not exists equipment_events_eq_time on public.equipment_events (equipment_id, occurred_at);
create index if not exists equipment_events_company_time on public.equipment_events (company_id, occurred_at);

-- 회사 단위 API 키. 키 원문은 만들 때 한 번만 보여 주고 DB 에는 sha256 만 둔다.
create table if not exists public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  name         text not null check (length(trim(name)) > 0),
  key_prefix   text not null,
  key_hash     text not null unique,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists api_keys_company on public.api_keys (company_id);

-- 분당 호출 수 (키당 분당 600회 제한)
create table if not exists public.api_key_usage (
  key_id uuid not null references public.api_keys(id) on delete cascade,
  minute timestamptz not null,
  hits   int not null default 0,
  primary key (key_id, minute)
);

-- 호출 1회 기록하고 이번 분의 누적 횟수를 돌려준다. 서버(서비스 키)만 부른다.
create or replace function public.api_key_hit(p_key_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_min timestamptz := date_trunc('minute', now()); v_hits int;
begin
  insert into public.api_key_usage (key_id, minute, hits) values (p_key_id, v_min, 1)
  on conflict (key_id, minute) do update set hits = api_key_usage.hits + 1
  returning hits into v_hits;
  update public.api_keys set last_used_at = now()
   where id = p_key_id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  -- 오래된 집계는 가끔 정리
  if random() < 0.01 then
    delete from public.api_key_usage where minute < now() - interval '1 day';
  end if;
  return v_hits;
end $$;
revoke all on function public.api_key_hit(uuid) from public, anon, authenticated;

-- 감사로그: 설비 상태(가동·정지)는 수시로 바뀌므로 기록하지 않는다. 나머지는 M2 와 같다.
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
         and not (tg_table_name = 'equipment' and k in ('status','status_changed_at','status_source','status_reason_id'))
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

-- API 키 만들기·폐기는 감사로그에 남긴다
drop trigger if exists audit on public.api_keys;
create trigger audit after insert or update or delete on public.api_keys
  for each row execute function public.audit_row();

-- ============================================================
-- RLS
-- ============================================================
alter table public.equipment_events enable row level security;
alter table public.api_keys         enable row level security;
alter table public.api_key_usage    enable row level security;   -- 정책 없음 = 서버만

-- 수신 이벤트: 소속 회사 전원 보기. 쓰기는 수신 API(서버)만.
drop policy if exists equipment_events_select on public.equipment_events;
create policy equipment_events_select on public.equipment_events for select to authenticated
  using (company_id in (select public.my_company_ids()));

-- API 키: 관리자만 보기·만들기·폐기 (해시만 저장되어 있음)
drop policy if exists api_keys_admin on public.api_keys;
create policy api_keys_admin on public.api_keys for all to authenticated
  using (public.has_role(company_id, array['admin']::member_role[]))
  with check (public.has_role(company_id, array['admin']::member_role[]));

grant select on public.equipment_events to authenticated;
grant select, insert, update on public.api_keys to authenticated;
grant all on public.equipment_events, public.api_keys, public.api_key_usage to service_role;
grant usage, select on sequence public.equipment_events_id_seq to service_role;
grant execute on function public.api_key_hit(uuid) to service_role;
