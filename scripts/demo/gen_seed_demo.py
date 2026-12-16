"""데모 회사 데이터 SQL 만들기 (PRD 8.6) → supabase/seed_demo.sql
수주 5, 금형 12, 작업일보 300, 발주 20, 변경 15 (+ 매출·수금).
날짜는 '실행한 날' 기준(근무일 n일 전)이라 언제 넣어도 지금 진행 중인 공장처럼 보인다.
같은 작업자·설비가 같은 시간에 두 곳에 있지 않게 배치한다.
사용: python3 scripts/demo/gen_seed_demo.py
"""
import math
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "supabase", "seed_demo.sql")
DEMO_NAME = "데모금형(주)"

# 공정(회사 기본 공정 코드) · 계획 분 · 작업자 후보 · 설비 후보 · 외주
PROCS = [
    ("P01", 480, [0, 1], []),
    ("P02", 1440, [0, 1], []),
    ("P03", 960, [0, 1], []),
    ("P04", 240, [], []),  # 소재 발주·입고 — 발주로 처리, 작업일보 없음
    ("P05", 1440, [2, 3, 4], [0, 1]),
    ("P06", 480, [], []),  # 열처리 외주
    ("P07", 1920, [2, 3, 4], [0, 1, 2]),
    ("P11", 1440, [5, 6], [3]),
    ("P12", 480, [7], [4]),
    ("P13", 960, [5, 6], [3]),
    ("P14", 240, [7], []),
    ("P15", 120, [], []),
]
CODES = [p[0] for p in PROCS]
STAGE = {"P01": "design", "P02": "design", "P03": "design", "P04": "design", "P05": "machining", "P06": "heat_treat",
         "P07": "machining", "P11": "assembly", "P12": "tryout", "P13": "rework", "P14": "tryout", "P15": "assembly"}

WORKERS = ["김철수", "이영호", "박민수", "최성훈", "정우진", "강동원", "윤재석", "한상길"]
EQUIP = [  # code, name, type
    ("MCT-01", "1호기 MCT", "mct"),
    ("MCT-02", "2호기 MCT", "mct"),
    ("MCT-03", "3호기 5축 MCT", "mct"),
    ("DR-01", "레이디얼 드릴", "drill"),
    ("TO-01", "트라이아웃 프레스 400T", "press_tryout"),
]
CUSTOMERS = ["한빛오토(주)", "대영기공(주)", "세진모터스(주)"]
SUPPLIERS = [("성서특수강", "supplier"), ("대구표준부품", "supplier"), ("동명열처리", "outsourcer")]

# 수주: 고객, 차종, 품번, 품명, 수주일(달력 n일 전), 납기(+n일), 금액(원), 상태
ORDERS = [
    (0, "NX7", "66111-NX700", "FRT DOOR INNER", 60, 20, 186_000_000, "in_progress"),
    (1, "SV3", "65511-SV300", "RR FLOOR PNL", 50, 5, 142_000_000, "in_progress"),
    (0, "NX7", "71211-NX700", "CTR PILLAR INNER", 95, -12, 96_000_000, "delivered"),
    (2, "TQ1", "84711-TQ100", "DASH LWR PNL", 12, 40, 118_000_000, "in_progress"),
    (1, "SV3", "87211-SV300", "ROOF RAIL", 75, -3, 88_000_000, "in_progress"),
]
# 금형: 수주, OP, 종류, 이름, 지금 공정 위치(이 앞은 완료), 계약금액, 담당 진행률(%) — None 이면 납품 완료
MOLDS = [
    (2, "OP10", "draw", "CTR PILLAR 드로우", None, 52_000_000),
    (2, "OP20", "trim_pierce", "CTR PILLAR 트림·피어스", None, 44_000_000),
    (4, "OP10", "draw", "ROOF RAIL 드로우", 9, 46_000_000),
    (4, "OP20", "trim_pierce", "ROOF RAIL 트림", 8, 42_000_000),
    (1, "OP10", "draw", "RR FLOOR 드로우", 8, 56_000_000),
    (1, "OP20", "trim_pierce", "RR FLOOR 트림·피어스", 7, 46_000_000),
    (1, "OP30", "flange_bend", "RR FLOOR 플랜지", 6, 40_000_000),
    (0, "OP10", "draw", "FRT DOOR 드로우", 6, 72_000_000),
    (0, "OP20", "trim_pierce", "FRT DOOR 트림·피어스", 4, 62_000_000),
    (0, "OP30", "flange_bend", "FRT DOOR 플랜지·벤딩", 2, 52_000_000),
    (3, "OP10", "draw", "DASH LWR 드로우", 1, 64_000_000),
    (3, "OP20", "trim_pierce", "DASH LWR 트림", 0, 54_000_000),
]
SLOTS = {"am": ("08:30", "12:00", 210), "pm": ("13:00", "17:30", 270)}
TARGET_LOGS = 300


def plan_logs():
    """금형별로 지금 공정부터 거꾸로 근무일을 채워 작업일보를 배치한다."""
    busy_w, busy_e = set(), set()
    logs = []  # (mold, code, back, slot, worker, equip, minutes, result, running)
    task_span = {}  # (mold, code) -> (first_back, last_back)
    # 오래된 금형(납품)은 10 근무일 전에서 시작, 나머지는 오늘부터
    for mi, m in enumerate(MOLDS):
        cur = m[4]
        last = len(CODES) if cur is None else cur
        back = 10 if cur is None else 0
        slot_i = 1  # pm 부터 거꾸로
        for ti in range(last, -1, -1):
            if ti >= len(CODES):
                continue
            code, minutes, ws, es = PROCS[ti]
            if not ws:
                if code in ("P04", "P06", "P15") and ti < last:
                    task_span[(mi, code)] = (back + 3, back)
                    back += 2  # 발주·외주 기간만큼 비운다
                continue
            in_progress = cur is not None and ti == cur
            need = minutes * (0.45 if in_progress else 1.0 + ((mi + ti) % 3) * 0.1)
            n = max(1, math.ceil(need / 240))
            first = None
            lastb = None
            placed = 0
            guard = 0
            while placed < n and guard < 400:
                guard += 1
                slot = ["am", "pm"][slot_i]
                w = next((w for w in ws if (w, back, slot) not in busy_w), None)
                e = next((e for e in es if (e, back, slot) not in busy_e), None) if es else None
                if w is not None and (not es or e is not None):
                    busy_w.add((w, back, slot))
                    if e is not None:
                        busy_e.add((e, back, slot))
                    logs.append([mi, code, back, slot, w, e, SLOTS[slot][2], "done", False])
                    lastb = back if lastb is None else lastb
                    first = back
                    placed += 1
                slot_i -= 1
                if slot_i < 0:
                    slot_i = 1
                    back += 1
            task_span[(mi, code)] = (first, lastb)
    return logs, task_span


# 진행 중 금형의 신호등이 골고루 나오게 (초록 5, 노랑 2, 빨강 3). ROOF RAIL(수주 4)은 납기가 이미 지나 빨강.
TARGET = {2: "red", 3: "red", 4: "yellow", 5: "green", 6: "red", 7: "green", 8: "green", 9: "yellow", 10: "green", 11: "green"}
DAY = 480  # 하루 근무 분


def plan_tasks(logs, span):
    """공정 계획일: 끝난 공정은 실제 작업한 날, 남은 공정은 오늘부터 차례로.
    노랑 금형은 진행 중 공정의 계획 종료를 어제로(하루 밀림), 납기는 목표 신호등에 맞춰 정한다."""
    actual = {}
    for l in logs:
        if not l[8]:
            actual[(l[0], l[1])] = actual.get((l[0], l[1]), 0) + l[6]
    plan, mold_due = {}, {}
    for mi, m in enumerate(MOLDS):
        cur = m[4]
        cursor = 0
        for ti, (code, minutes, _ws, _es) in enumerate(PROCS):
            if cur is None or ti < cur:
                if (mi, code) in span:
                    a, b = span[(mi, code)]
                elif code == "P06":
                    a0 = span.get((mi, "P07"), (13, 0))[0] + 1
                    a, b = a0 + 3, a0
                else:  # 소재 발주 등 작업일보가 없는 공정: 다음 공정 바로 앞
                    nxt = next((span[(mi, c)][0] for c in CODES[ti + 1:] if (mi, c) in span), 15)
                    a, b = nxt + 2, nxt + 1
                plan[(mi, code)] = (f"pg_temp.demo_wd({a})", f"pg_temp.demo_wd({b})")
                continue
            rem = minutes - actual.get((mi, code), 0) if ti == cur else minutes
            days = max(1, -(-max(rem, 0) // DAY))
            if ti == cur:
                first = span[(mi, code)][0] if (mi, code) in span else 0
                if TARGET[mi] == "yellow":  # 계획보다 하루 밀림: 어제 끝났어야 했음
                    start, end = f"pg_temp.demo_wd({max(first, 2)})", "pg_temp.demo_wd(1)"
                else:
                    start = f"pg_temp.demo_wd({first})" if first else "pg_temp.demo_fwd(0)"
                    end = f"pg_temp.demo_fwd({cursor + days - 1})"
            else:
                start, end = f"pg_temp.demo_fwd({cursor})", f"pg_temp.demo_fwd({cursor + days - 1})"
            plan[(mi, code)] = (start, end)
            cursor += days
        if cur is None or m[0] == 4:
            continue
        last = cursor - 1  # 예상 완료 = 마지막 공정 끝
        due = last + 4 if TARGET[mi] in ("green", "yellow") else max(last - 4, 1)
        mold_due[mi] = f"pg_temp.demo_fwd({due})"
    return plan, mold_due


def main():
    logs, span = plan_logs()
    print("planned before trim", len(logs))
    # 300건으로 맞춘다: 많으면 납품 금형의 오래된 기록부터 뺀다
    logs.sort(key=lambda l: (-l[2]))
    while len(logs) > TARGET_LOGS:
        logs.pop(0)
    assert len(logs) == TARGET_LOGS, len(logs)
    # 진행 중 공정의 오늘(back=0) 오전 기록 두 개는 '지금 작업 중'(안 끝남)
    running = 0
    for l in logs:
        mi = l[0]
        if l[2] == 0 and l[3] == "am" and MOLDS[mi][4] is not None and CODES[MOLDS[mi][4]] == l[1] and running < 2 and l[5] is not None:
            l[8] = True
            running += 1
    # 불량 3건 (자동으로 변경 초안이 생긴다)
    defect_idx = [i for i, l in enumerate(logs) if l[1] in ("P07", "P11", "P12") and not l[8]][5::23][:3]
    for i in defect_idx:
        logs[i][7] = "defect"
    # 공정 범위 다시 계산
    span = {}
    for l in logs:
        k = (l[0], l[1])
        a, b = span.get(k, (l[2], l[2]))
        span[k] = (max(a, l[2]), min(b, l[2]))

    plan, mold_due = plan_tasks(logs, span)

    q = []
    w = q.append
    w("-- ============================================================")
    w("-- DSEM 데모 회사 데이터 (PRD 8.6) — 시연·연습용")
    w("-- 수주 5, 금형 12, 작업일보 300, 발주 20, 변경 15, 매출·수금. 날짜는 실행한 날 기준이다.")
    w("-- ※ 실제 회사 데이터와 섞이지 않도록 '데모금형(주)'라는 별도 회사로 만든다. 다 보면 seed_demo_remove.sql 로 지운다.")
    w("-- 사용: 12번째 줄의 이메일을 DSEM 에 로그인하는 본인 이메일로 바꾸고 실행 → 상단 [회사 전환]에서 '데모금형(주)' 선택.")
    w("-- 이 파일은 scripts/demo/gen_seed_demo.py 가 만든다 (직접 고치지 말 것).")
    w("-- ============================================================")
    w("begin;")
    w("")
    w("create temp table demo_ref (k text primary key, id uuid not null) on commit drop;")
    w("create temp table demo_opt (k text primary key, v text) on commit drop;")
    w("insert into demo_opt values ('owner_email', 'admin@daesung.test');  -- ← 여기에 본인 로그인 이메일")
    w("")
    w("-- 오늘(한국 시간)부터 근무일(월~금) n일 전")
    w("create function pg_temp.demo_wd(n int) returns date language sql stable as $$")
    w("  select d::date from generate_series((now() at time zone 'Asia/Seoul')::date - 400, (now() at time zone 'Asia/Seoul')::date, interval '1 day') d")
    w("   where extract(isodow from d) between 1 and 5 order by d desc offset n limit 1")
    w("$$;")
    w("-- 오늘(한국 시간)부터 근무일 n일 뒤 (0 = 오늘, 주말이면 다음 월요일)")
    w("create function pg_temp.demo_fwd(n int) returns date language sql stable as $$")
    w("  select d::date from generate_series((now() at time zone 'Asia/Seoul')::date, (now() at time zone 'Asia/Seoul')::date + 400, interval '1 day') d")
    w("   where extract(isodow from d) between 1 and 5 order by d offset n limit 1")
    w("$$;")
    w("create function pg_temp.demo_at(n int, hhmm text) returns timestamptz language sql stable as $$")
    w("  select (pg_temp.demo_wd(n) + hhmm::time) at time zone 'Asia/Seoul'")
    w("$$;")
    w("create function pg_temp.ref(k text) returns uuid language sql stable as $$ select id from demo_ref where demo_ref.k = ref.k $$;")
    w("")
    w("do $$")
    w("declare c uuid; v_owner uuid; v_id uuid; v_today date := (now() at time zone 'Asia/Seoul')::date; i int;")
    w("begin")
    w(f"  if exists (select 1 from public.companies where name = '{DEMO_NAME}') then")
    w(f"    raise exception '데모 회사가 이미 있습니다. 먼저 seed_demo_remove.sql 을 실행하세요';")
    w("  end if;")
    w(f"  insert into public.companies (name, mold_no_prefix, onboarding_done, target_cost_ratio) values ('{DEMO_NAME}', 'DM', true, 0.8) returning id into c;")
    w("  insert into demo_ref values ('c', c);")
    w("  perform public.seed_company_defaults(c);")
    w("  select id into v_owner from auth.users where lower(email) = lower((select v from demo_opt where k = 'owner_email'));")
    w("  if v_owner is not null then")
    w("    insert into public.memberships (company_id, user_id, role, status, approved_by, approved_at) values (c, v_owner, 'admin', 'active', v_owner, now());")
    w("    insert into demo_ref values ('owner', v_owner);")
    w("  else")
    w("    raise exception '12번째 줄의 이메일(%)로 가입한 사용자가 없습니다. 이메일을 고친 뒤 다시 실행하세요', (select v from demo_opt where k = 'owner_email');")
    w("  end if;")
    w("")
    w("  -- 거래처·작업자·설비·임률")
    for i, n in enumerate(CUSTOMERS):
        w(f"  insert into public.partners (company_id, name, is_customer) values (c, '{n}', true) returning id into v_id; insert into demo_ref values ('cus{i}', v_id);")
    for i, (n, kind) in enumerate(SUPPLIERS):
        col = "is_outsourcer" if kind == "outsourcer" else "is_supplier"
        w(f"  insert into public.partners (company_id, name, {col}) values (c, '{n}', true) returning id into v_id; insert into demo_ref values ('sup{i}', v_id);")
    for i, n in enumerate(WORKERS):
        w(f"  insert into public.workers (company_id, name, employee_no, sort) values (c, '{n}', 'D{i + 1:02d}', {i + 1}) returning id into v_id; insert into demo_ref values ('w{i}', v_id);")
    for i, (code, n, typ) in enumerate(EQUIP):
        w(f"  insert into public.equipment (company_id, code, name, type, sort) values (c, '{code}', '{n}', '{typ}', {i + 1}) returning id into v_id; insert into demo_ref values ('e{i}', v_id);")
    w("  insert into public.labor_rates (company_id, target_type, rate_per_hour, effective_from) values (c, 'company', 42000, v_today - 120);")
    for i, rate in [(0, 65000), (1, 65000), (2, 85000), (4, 70000)]:
        w(f"  insert into public.labor_rates (company_id, target_type, target_id, rate_per_hour, effective_from) values (c, 'equipment', pg_temp.ref('e{i}'), {rate}, v_today - 120);")
    w("")
    w("  -- 수주·금형·금액")
    for oi, (cus, car, pno, pname, odays, due, amt, st) in enumerate(ORDERS):
        w(f"  insert into public.orders (company_id, order_no, customer_id, order_date, project_name, part_no, part_name, due_date, amount, status)"
          f" values (c, public.next_number(c, 'SO'), pg_temp.ref('cus{cus}'), v_today - {odays}, '{car}', '{pno}', '{pname}', v_today + ({due}), {amt}, '{st}')"
          f" returning id into v_id; insert into demo_ref values ('o{oi}', v_id);")
    for mi, (oi, op, die, name, cur, amount) in enumerate(MOLDS):
        o = ORDERS[oi]
        if cur is None:
            status = "delivered"
        else:
            status = STAGE[CODES[cur]]
        delivered = "v_today - 12" if cur is None else "null"
        start = f"v_today - {o[4] - 3}"
        w(f"  insert into public.molds (company_id, order_id, mold_no, op_no, die_type, name, manager_user_id, planned_start, due_date, delivered_on, status)"
          f" values (c, pg_temp.ref('o{oi}'), public.next_number(c, 'DM'), '{op}', '{die}', '{name}', v_owner, {start}, {mold_due.get(mi, f'v_today + ({o[5]})')}, {delivered}, '{status}')"
          f" returning id into v_id; insert into demo_ref values ('m{mi}', v_id);")
        w(f"  insert into public.mold_finance (mold_id, company_id, contract_amount, target_cost) values (v_id, c, {amount}, {int(amount * 0.78)});")
    w("")
    w("  -- 공정 (이 앞은 완료, 지금 위치는 진행 중, 뒤는 대기)")
    for mi, m in enumerate(MOLDS):
        cur = m[4]
        o = ORDERS[m[0]]
        for ti, (code, minutes, ws, es) in enumerate(PROCS):
            if cur is None or ti < cur:
                st = "done"
            elif ti == cur:
                st = "in_progress"
            else:
                st = "waiting"
            outs = "true" if code == "P06" else "false"
            ps, pe = plan[(mi, code)]
            eq = f"pg_temp.ref('e{es[0]}')" if es else "null"
            asg = f"pg_temp.ref('w{ws[0]}')" if (st == "in_progress" and ws) else "null"
            extra = ""
            if code == "P06" and st == "done":
                a, b = span.get((mi, "P07"), (None, None))
                # 열처리 입고: 정삭 첫 기록 하루 전
                n = (a + 1) if a is not None else 12
                extra = f", actual_start = pg_temp.demo_at({n + 3}, '09:00'), actual_end = pg_temp.demo_at({n}, '17:00')"
            w(f"  insert into public.mold_tasks (company_id, mold_id, process_id, seq, equipment_id, assignee_worker_id, planned_start, planned_end, planned_minutes, status, is_outsourced)"
              f" values (c, pg_temp.ref('m{mi}'), (select id from public.processes where company_id = c and code = '{code}'), {(ti + 1) * 10}, {eq}, {asg},"
              f" {ps}, {pe}, {minutes}, '{st}', {outs}) returning id into v_id; insert into demo_ref values ('t{mi}_{code}', v_id);")
            if extra:
                w(f"  update public.mold_tasks set {extra[2:]} where id = v_id;")
    w("  -- 수주 납기 = 그 수주의 금형 납기 중 가장 늦은 날")
    for oi, o in enumerate(ORDERS):
        if o[7] == "in_progress" and any(mi in mold_due for mi, m in enumerate(MOLDS) if m[0] == oi):
            w(f"  update public.orders set due_date = (select max(due_date) from public.molds where order_id = pg_temp.ref('o{oi}')) where id = pg_temp.ref('o{oi}');")
    w("  -- 납품 금형 기타 비용 (작업일보는 최근 300건만 넣어서 빠진 원가를 채움)")
    for mi, cat, amt, memo in [(0, "outsourcing", 15_000_000, "외주 정밀 가공"), (0, "other", 7_000_000, "트라이아웃 소재·운송"),
                               (1, "outsourcing", 13_000_000, "외주 정밀 가공"), (1, "other", 6_000_000, "트라이아웃 소재·운송")]:
        w(f"  insert into public.cost_adjustments (company_id, mold_id, category, amount, cost_date, memo) values (c, pg_temp.ref('m{mi}'), '{cat}', {amt}, v_today - 14, '{memo}');")
    w("end $$;")
    w("")
    w("-- 작업일보 300건 (같은 사람·설비가 같은 시간에 겹치지 않게 배치됨). 불량 3건은 DB 가 변경 초안을 자동으로 만든다.")
    w("create function pg_temp.demo_log(mi int, code text, n int, slot text, wi int, ei int, minutes int, res text, running boolean) returns void language sql as $$")
    w("  insert into public.work_logs (company_id, mold_task_id, mold_id, worker_id, equipment_id, started_at, ended_at, work_minutes, result, defect_type_id, note, source)")
    w("  select pg_temp.ref('c'), pg_temp.ref('t' || mi || '_' || code), pg_temp.ref('m' || mi), pg_temp.ref('w' || wi),")
    w("         case when ei is null then null else pg_temp.ref('e' || ei) end,")
    w("         case when running then now() - interval '95 minutes' else pg_temp.demo_at(n, case slot when 'am' then '08:30' else '13:00' end) end,")
    w("         case when running then null else pg_temp.demo_at(n, case slot when 'am' then '12:00' else '17:30' end) end,")
    w("         case when running then null else minutes end, res::public.work_result,")
    w("         case when res = 'defect' then (select id from public.defect_types where company_id = pg_temp.ref('c') and name = '치수 불량') end,")
    w("         case when res = 'defect' then '측정 결과 공차 벗어남' end, 'shop'")
    w("$$;")
    for l in sorted(logs, key=lambda l: (-l[2], l[3] != "am")):
        mi, code, n, slot, wi, ei, minutes, res, run = l
        e = "null" if ei is None else str(ei)
        w(f"select pg_temp.demo_log({mi}, '{code}', {n}, '{slot}', {wi}, {e}, {minutes}, '{res}', {str(run).lower()});")
    w("")
    w("do $$")
    w("declare c uuid := pg_temp.ref('c'); v_today date := (now() at time zone 'Asia/Seoul')::date; v_po uuid; v_id uuid; v_pay uuid;")
    w("begin")
    w("  -- 발주 20건: 소재 9(입고), 열처리 외주 8(입고), 표준품 3(발주중·납기지남 / 일부입고 / 작성중)")
    po = []
    for mi, m in enumerate(MOLDS):
        cur = m[4]
        if cur is None or cur > 3:
            if len([p for p in po if p[0] == "material"]) < 9:
                po.append(("material", mi))
    for mi, m in enumerate(MOLDS):
        cur = m[4]
        if cur is None or cur > 5:
            po.append(("outsourcing", mi))
    po = po[:17]
    po += [("std_overdue", 4), ("std_partial", 5), ("std_draft", 7)]
    assert len(po) == 20, len(po)
    for k, (kind, mi) in enumerate(po):
        a, _ = span.get((mi, "P05"), (14, 0))
        a = a if a is not None else 14
        if kind == "material":
            sup, typ, st, d, due, items = 0, "material", "received", a + 6, a + 2, [("SKD11 각재", "620x480x220", 2, 1_850_000), ("SS400 각재", "800x600x180", 1, 920_000)]
        elif kind == "outsourcing":
            b, _ = span.get((mi, "P07"), (8, 0))
            b = b if b is not None else 8
            sup, typ, st, d, due, items = 2, "outsourcing", "received", b + 5, b + 1, [("열처리 (진공 HRC58~60)", "인서트 일체", 1, 1_150_000)]
        elif kind == "std_overdue":
            sup, typ, st, d, due, items = 1, "standard_part", "ordered", 8, 2, [("가이드 포스트 Ø50", "MISUMI 호환", 4, 86_000), ("스트리퍼 볼트 M16", "L=120", 12, 9_500)]
        elif kind == "std_partial":
            sup, typ, st, d, due, items = 1, "standard_part", "partial", 6, -3, [("가스 스프링 1500kgf", "스트로크 50", 6, 128_000), ("캠 유닛", "30°", 1, 680_000)]
        else:
            sup, typ, st, d, due, items = 1, "standard_part", "draft", 0, -10, [("코일 스프링", "Ø40x100", 20, 12_000)]
        supply = sum(q * p for _, _, q, p in items)
        mold_ref = f"pg_temp.ref('m{mi}')"
        due_sql = f"pg_temp.demo_wd({due})" if due >= 0 else f"v_today + {-due}"
        conf = "now()" if st != "draft" else "null"
        w(f"  insert into public.purchase_orders (company_id, po_no, type, supplier_id, mold_id, order_date, due_date, status, supply_amount, vat_amount, confirmed_at)"
          f" values (c, public.next_number(c, 'PO'), '{typ}', pg_temp.ref('sup{sup}'), {mold_ref}, pg_temp.demo_wd({d}), {due_sql}, '{st}', {supply}, {supply // 10}, {conf}) returning id into v_po;")
        for si, (desc, spec, qty, price) in enumerate(items):
            if st == "received":
                rq, ron = qty, f"pg_temp.demo_wd({max(due - 1, 0)})"
            elif st == "partial" and si == 0:
                rq, ron = qty // 2, "pg_temp.demo_wd(1)"
            else:
                rq, ron = 0, "null"
            task = f"pg_temp.ref('t{mi}_P06')" if typ == "outsourcing" else "null"
            w(f"  insert into public.purchase_order_items (company_id, po_id, sort, task_id, description, spec, qty, unit_price, amount, received_qty, received_on)"
              f" values (c, v_po, {si + 1}, {task}, '{desc}', '{spec}', {qty}, {price}, {qty * price}, {rq}, {ron});")
    w("")
    w("  -- 변경 12건 (불량 3건은 작업일보에서 자동으로 생겨 모두 15건)")
    changes = [
        (0, "eo", "제품 R 형상 변경 (R5→R8)", "internal", None, "done", True, 2_400_000, True),
        (1, "customer_request", "고객 요청: 피어스 홀 2개 추가", "customer", None, "done", True, 1_800_000, True),
        (2, "tryout_issue", "T/O 1차: 플랜지 주름", "internal", 1, "done", False, None, False),
        (2, "tryout_issue", "T/O 2차: 스프링백 0.8mm", "internal", 2, "in_progress", False, None, False),
        (3, "tryout_issue", "T/O 1차: 버 발생", "internal", 1, "open", False, None, False),
        (2, "customer_request", "고객 요청: 엠보 높이 1mm 상향", "customer", None, "in_progress", True, 3_200_000, False),
        (4, "eo", "설계변경 EO-2231: 비드 위치 이동", "internal", None, "in_progress", True, 2_100_000, False),
        (4, "tryout_issue", "T/O 1차: 크랙 (코너부)", "internal", 1, "done", False, None, False),
        (5, "customer_request", "고객 요청: 판두께 1.2→1.4 변경", "customer", None, "open", True, 4_500_000, False),
        (7, "eo", "설계변경: 트림라인 수정", "internal", None, "open", False, None, False),
        (8, "other", "인서트 재질 SKD11 → SKD61 변경 검토", "internal", None, "open", False, None, False),
        (10, "customer_request", "고객 요청: 부품 번호 각인 추가", "customer", None, "open", True, 600_000, False),
    ]
    for k, (mi, typ, title, req, rnd, st, billable, amt, billed) in enumerate(changes):
        rnd_sql = str(rnd) if rnd else "null"
        amt_sql = str(amt) if amt else "null"
        done = f"pg_temp.demo_at({3 + k % 5}, '16:00')" if st == "done" else "null"
        billed_on = f"pg_temp.demo_wd({2 + k % 3})" if billed else "null"
        est = 240 * (1 + k % 4)
        w(f"  insert into public.change_records (company_id, change_no, mold_id, type, title, requester, requested_on, tryout_round, est_minutes, est_cost, billable, bill_amount, billed, billed_on, status, done_at)"
          f" values (c, public.next_number(c, 'CH'), pg_temp.ref('m{mi}'), '{typ}', '{title}', '{req}', pg_temp.demo_wd({4 + k * 2}), {rnd_sql}, {est}, {est * 1100},"
          f" {str(billable).lower()}, {amt_sql}, {str(billed).lower()}, {billed_on}, '{st}', {done});")
    w("")
    w("  -- 매출·수금: 납품 수주는 금형별 매출(1건 수금 완료), 진행 수주는 선급금 30%")
    w("  insert into public.sales (company_id, order_id, mold_id, sales_date, supply_amount, vat_amount, memo) values (c, pg_temp.ref('o2'), pg_temp.ref('m0'), v_today - 10, 52000000, 5200000, '납품') returning id into v_id;")
    w("  insert into public.payments (company_id, partner_id, paid_on, amount, method, memo) values (c, pg_temp.ref('cus0'), v_today - 2, 57200000, 'transfer', 'CTR PILLAR OP10') returning id into v_pay;")
    w("  insert into public.payment_allocations (company_id, payment_id, sales_id, amount) values (c, v_pay, v_id, 57200000);")
    w("  insert into public.sales (company_id, order_id, mold_id, sales_date, supply_amount, vat_amount, memo) values (c, pg_temp.ref('o2'), pg_temp.ref('m1'), v_today - 10, 44000000, 4400000, '납품');")
    w("  insert into public.sales (company_id, order_id, sales_date, supply_amount, vat_amount, memo) values (c, pg_temp.ref('o0'), v_today - 55, 55800000, 5580000, '선급금 30%') returning id into v_id;")
    w("  insert into public.payments (company_id, partner_id, paid_on, amount, method, memo) values (c, pg_temp.ref('cus0'), v_today - 40, 61380000, 'bill', '선급금') returning id into v_pay;")
    w("  insert into public.payment_allocations (company_id, payment_id, sales_id, amount) values (c, v_pay, v_id, 61380000);")
    w("  insert into public.sales (company_id, order_id, sales_date, supply_amount, vat_amount, memo) values (c, pg_temp.ref('o1'), v_today - 45, 42600000, 4260000, '선급금 30%');")
    w("  insert into public.sales (company_id, order_id, sales_date, supply_amount, vat_amount, memo) values (c, pg_temp.ref('o4'), v_today - 70, 26400000, 2640000, '선급금 30%') returning id into v_id;")
    w("  insert into public.payments (company_id, partner_id, paid_on, amount, method, memo) values (c, pg_temp.ref('cus1'), v_today - 60, 15000000, 'transfer', '선급금 일부') returning id into v_pay;")
    w("  insert into public.payment_allocations (company_id, payment_id, sales_id, amount) values (c, v_pay, v_id, 15000000);")
    w("")
    w("  -- 진척률·신호등은 화면을 처음 열 때 앱이 계산한다(metrics_date 가 비어 있음, D-077)")
    w("end $$;")
    w("")
    w("commit;")
    w("notify pgrst, 'reload schema';")
    w(f"select '{DEMO_NAME} 만들기 완료' as 결과,")
    w(f"  (select count(*) from public.orders o join public.companies c on c.id = o.company_id where c.name = '{DEMO_NAME}') as 수주,")
    w(f"  (select count(*) from public.molds o join public.companies c on c.id = o.company_id where c.name = '{DEMO_NAME}') as 금형,")
    w(f"  (select count(*) from public.work_logs o join public.companies c on c.id = o.company_id where c.name = '{DEMO_NAME}') as 작업일보,")
    w(f"  (select count(*) from public.purchase_orders o join public.companies c on c.id = o.company_id where c.name = '{DEMO_NAME}') as 발주,")
    w(f"  (select count(*) from public.change_records o join public.companies c on c.id = o.company_id where c.name = '{DEMO_NAME}') as 변경;")
    open(OUT, "w").write("\n".join(q) + "\n")
    print("logs", len(logs), "running", running, "defects", len(defect_idx), "lines", len(q))


if __name__ == "__main__":
    main()
