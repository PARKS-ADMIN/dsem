-- ============================================================
-- M4 3부 원가·임률: 기타 비용(수기), 임률 저장 규칙 (PRD F7, 7.9 S70~S72, 10.4)
-- 원가 자체는 저장하지 않고 화면을 열 때 작업일보·발주·기타 비용·임률로 계산한다.
-- 이 파일은 M4 2부 파일(20261222000001_m4_changes.sql) 다음에 실행한다. 두 번 실행해도 괜찮다.
-- ============================================================

do $$ begin
  create type public.cost_category as enum ('material','outsourcing','internal','other');
exception when duplicate_object then null; end $$;

-- 기타 비용 (원가 상세 [기타 비용 추가]). 항목(category)별로 원가의 해당 칸에 더한다. 빼는 조정은 음수
create table if not exists public.cost_adjustments (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  mold_id    uuid not null,
  category   public.cost_category not null default 'other',
  amount     bigint not null check (amount between -100000000000 and 100000000000 and amount <> 0),
  cost_date  date not null default ((now() at time zone 'Asia/Seoul')::date),
  memo       text not null check (length(trim(memo)) > 0),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, mold_id) references public.molds(company_id, id) on delete cascade
);
create index if not exists cost_adjustments_mold_idx on public.cost_adjustments (mold_id, cost_date);

drop trigger if exists set_updated_at on public.cost_adjustments;
create trigger set_updated_at before update on public.cost_adjustments for each row execute function public.set_updated_at();
drop trigger if exists audit on public.cost_adjustments;
create trigger audit after insert or update or delete on public.cost_adjustments for each row execute function public.audit_row();

alter table public.cost_adjustments enable row level security;
drop policy if exists cost_adjustments_select on public.cost_adjustments;
create policy cost_adjustments_select on public.cost_adjustments for select to authenticated
  using (public.has_role(company_id, array['admin','manager','executive']::member_role[]));
drop policy if exists cost_adjustments_write on public.cost_adjustments;
create policy cost_adjustments_write on public.cost_adjustments for all to authenticated
  using (public.has_role(company_id, array['admin','manager']::member_role[]))
  with check (public.has_role(company_id, array['admin','manager']::member_role[]));
grant select, insert, update, delete on public.cost_adjustments to authenticated;
grant all on public.cost_adjustments to service_role;

-- ============================================================
-- 임률: 같은 대상·같은 적용 시작일에는 하나만 (같은 날 두 번 바꾸면 마지막 값)
-- ============================================================
delete from public.labor_rates a
 using public.labor_rates b
 where a.company_id = b.company_id and a.target_type = b.target_type
   and a.target_id is not distinct from b.target_id and a.effective_from = b.effective_from
   and (a.created_at < b.created_at or (a.created_at = b.created_at and a.id < b.id));
create unique index if not exists labor_rates_target_from_key
  on public.labor_rates (company_id, target_type, coalesce(target_id, '00000000-0000-0000-0000-000000000000'::uuid), effective_from);

-- 임률 저장: 적용 시작일부터 새 값. 그 날짜에 이미 있으면 덮어쓰고, 바로 앞 값과 같으면 아무것도 안 한다.
-- 적용 시작일 이전 작업일보의 원가는 바뀌지 않는다 (PRD S72)
create or replace function public.set_labor_rate(p_company_id uuid, p_target_type public.rate_target, p_target_id uuid,
                                                 p_rate bigint, p_from date) returns boolean
language plpgsql security invoker set search_path = public as $$
declare v_prev bigint; v_from date := coalesce(p_from, (now() at time zone 'Asia/Seoul')::date);
begin
  if not public.has_role(p_company_id, array['admin','manager']::member_role[]) then
    raise exception '권한이 없습니다' using errcode = '42501';
  end if;
  if p_rate is null or p_rate < 0 or p_rate > 10000000 then
    raise exception '임률을 확인하세요' using errcode = '22023';
  end if;
  if (p_target_type = 'company') <> (p_target_id is null) then
    raise exception '임률 대상을 확인하세요' using errcode = '22023';
  end if;
  if p_target_type = 'process' and not exists (select 1 from public.processes where id = p_target_id and company_id = p_company_id) then
    raise exception '공정을 찾을 수 없습니다' using errcode = '22023';
  end if;
  if p_target_type = 'equipment' and not exists (select 1 from public.equipment where id = p_target_id and company_id = p_company_id) then
    raise exception '설비를 찾을 수 없습니다' using errcode = '22023';
  end if;
  select rate_per_hour into v_prev from public.labor_rates
   where company_id = p_company_id and target_type = p_target_type and target_id is not distinct from p_target_id and effective_from <= v_from
   order by effective_from desc, created_at desc limit 1;
  if v_prev is not distinct from p_rate then return false; end if;
  insert into public.labor_rates (company_id, target_type, target_id, rate_per_hour, effective_from, created_by)
  values (p_company_id, p_target_type, p_target_id, p_rate, v_from, auth.uid())
  on conflict (company_id, target_type, coalesce(target_id, '00000000-0000-0000-0000-000000000000'::uuid), effective_from)
  do update set rate_per_hour = excluded.rate_per_hour, created_at = now(), created_by = excluded.created_by;
  return true;
end $$;

revoke execute on function public.set_labor_rate(uuid, public.rate_target, uuid, bigint, date) from public, anon;
grant execute on function public.set_labor_rate(uuid, public.rate_target, uuid, bigint, date) to authenticated, service_role;
