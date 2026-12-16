-- ============================================================
-- DSEM 데모 회사 지우기 — seed_demo.sql 로 만든 '데모금형(주)'와 그 데이터 전부.
-- 다른 회사(실제 회사) 데이터는 건드리지 않는다. 여러 번 실행해도 괜찮다.
-- ============================================================
do $$
declare v_id uuid;
begin
  select id into v_id from public.companies where name = '데모금형(주)';
  if v_id is null then
    raise notice '데모 회사가 없습니다';
    return;
  end if;
  -- 회사를 지우면 수주·금형·작업일보 등은 모두 함께 지워진다(on delete cascade)
  delete from public.companies where id = v_id;
  -- 변경 기록(감사로그)은 회사와 묶여 있지 않아 따로 지운다
  delete from public.audit_logs where company_id = v_id;
end $$;
select case when exists (select 1 from public.companies where name = '데모금형(주)') then '남아 있음' else '데모 회사 지움' end as 결과;
