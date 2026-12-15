-- M2 2부: 현장 작업 화면 (S40~S42)
-- 이 파일은 여러 번 실행해도 안전하다 (create or replace / on conflict).
--
-- 현장 기록(작업 시작·일시정지·종료, 비가동)은 서버가 작업자를 확인한 뒤 서비스 키로 쓴다 (PRD 8.5, D-023).
-- 그래서 새 테이블은 없고, 공정 표 저장에 '담당 작업자' 칸과 작업 사진 저장소만 더한다.

-- ============================================================
-- 공정 표 저장: 담당 작업자(assignee_worker_id) 칸 추가.
-- 줄에 그 키가 없으면 기존 담당을 그대로 둔다 (예전 화면과 호환)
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
      insert into public.mold_tasks (company_id, mold_id, seq, process_id, part_id, equipment_id, assignee_worker_id,
                                     planned_start, planned_end, planned_minutes, is_outsourced, status, note)
      values (v_company, p_mold_id, v_i * 10, (v_r ->> 'process_id')::uuid,
              nullif(v_r ->> 'part_id', '')::uuid, nullif(v_r ->> 'equipment_id', '')::uuid,
              nullif(v_r ->> 'assignee_worker_id', '')::uuid,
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
        assignee_worker_id = case when v_r ? 'assignee_worker_id'
                                  then nullif(v_r ->> 'assignee_worker_id', '')::uuid
                                  else assignee_worker_id end,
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

revoke execute on function public.save_mold_tasks(uuid, jsonb) from public, anon;
grant execute on function public.save_mold_tasks(uuid, jsonb) to authenticated, service_role;

-- 현장 화면 '오늘 내 작업' 조회용
create index if not exists mold_tasks_assignee_idx on public.mold_tasks (assignee_worker_id, status);
create index if not exists kiosk_devices_company_idx on public.kiosk_devices (company_id, active);

-- ============================================================
-- 작업 사진 저장소 'work-photos' (비공개, 서명 주소로만)
-- 경로: {company_id}/{yyyy-mm}/{work_log_id}/{n}.jpg  (PRD 8.5)
-- ============================================================
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('work-photos', 'work-photos', false)
    on conflict (id) do nothing;
  end if;
end $$;
