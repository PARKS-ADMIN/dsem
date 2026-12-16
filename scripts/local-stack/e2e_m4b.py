"""M4 2부 변경이력·감사로그(S60·S61·S62) 끝-끝 테스트. e2e_m4.py 다음에 돌린다.
현장 '불량' → 변경 초안 자동 → T/O 지적 등록(차수·청구) → 재작업 공정 추가 → 작업일보 시간·원가 자동 합산
→ 미청구 합계 카드 → 청구 완료 → 완료 처리 → 금형 '변경이력' 탭 → ★ 납기 12/20 → 12/24 변경 기록 → 전체 변경 기록·CSV
"""
import os, re, subprocess
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)
    print("shot", name, page.url)


def sql(q):
    out = subprocess.run(["psql", "-h", f"{STACK}/pg", "-p", "54329", "-U", "postgres", "-d", "mes_local", "-qtAc", q],
                         capture_output=True, text=True, check=True)
    return out.stdout.strip()


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


def won(n):
    return f"{n:,}"


cid = sql("select id from companies where name like '%대성%' limit 1")
mold_no = sql("select mold_no from molds where mold_no like 'DS-%-002' limit 1")
mold = sql(f"select id from molds where mold_no = '{mold_no}'")
# 이전 실행이 남긴 테스트 변경 정리 (현장 불량 초안은 남긴다)
sql(f"delete from work_logs where mold_task_id in (select t.id from mold_tasks t join change_records c on c.id = t.change_record_id where c.company_id = '{cid}' and c.title like 'E2E %')")
sql(f"delete from mold_tasks where change_record_id in (select id from change_records where company_id = '{cid}' and title like 'E2E %')")
sql(f"delete from change_records where company_id = '{cid}' and title like 'E2E %'")
sql(f"update molds set due_date = '2026-12-20' where id = '{mold}'")

# ── 0) 현장(e2e_m2_shop)에서 '불량·재작업'으로 끝낸 작업 → 변경 초안이 자동으로 있어야 한다
auto = sql(f"select count(*) from change_records c join work_logs l on l.id = c.source_work_log_id "
           f"where c.company_id = '{cid}' and c.type = 'defect' and l.result = 'defect'")
assert int(auto) >= 1, f"불량 작업일보에서 변경 초안이 안 생김: {auto}"
auto_title = sql(f"select title from change_records where company_id = '{cid}' and source_work_log_id is not null order by created_at limit 1")
assert auto_title.startswith("불량: 치수 불량"), auto_title

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    errors = []
    c = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR")
    a = c.new_page()
    a.on("dialog", lambda d: d.accept())
    a.on("pageerror", lambda e: errors.append(str(e)))
    login(a, "admin@daesung.test", "newpass123")

    # ── 1) 목록: 불량 초안이 보이고, 위쪽 카드에 불량 사유 상위가 나온다
    a.get_by_role("navigation").get_by_role("link", name="변경이력").first.click()
    a.wait_for_url(f"{BASE}/changes")
    expect(a.locator("[data-testid=change-row]:visible", has_text=auto_title).first).to_be_visible()
    expect(a.get_by_test_id("ch-kpi-reason").locator("visible=true")).to_contain_text("치수 불량")
    unbilled_before = int(sql(f"select coalesce(sum(bill_amount), 0) from change_records where company_id = '{cid}' and billable and not billed"))

    # ── 2) T/O 지적 등록: 차수·청구 대상·금액
    a.get_by_role("link", name="+ 변경 등록").locator("visible=true").first.click()
    a.wait_for_url(f"{BASE}/changes/new")
    a.locator("#ch-mold:visible").select_option(mold)
    a.locator("#ch-type:visible").select_option("tryout_issue")
    expect(a.locator("#ch-round:visible")).to_be_visible()
    a.locator("#ch-round:visible").fill("2")
    a.locator("#ch-title:visible").fill("E2E T/O 2차 버 발생")
    a.locator("#ch-requester:visible").select_option("customer")
    a.locator("#ch-est-hours:visible").fill("3")
    a.locator("#ch-billable:visible").check()
    a.locator("#ch-bill-amount:visible").fill("1500000")
    shot(a, "m4b-01-change-new")
    a.get_by_role("button", name="저장").locator("visible=true").click()
    a.wait_for_url(re.compile(rf"{BASE}/changes/[0-9a-f-]{{36}}\?done=saved"))
    ch = a.url.split("/changes/")[1].split("?")[0]
    row = sql(f"select change_no || '|' || type || '|' || tryout_round || '|' || billable || '|' || bill_amount || '|' || est_minutes || '|' || status from change_records where id = '{ch}'")
    no, typ, rnd, bill, amt, est, st = row.split("|")
    assert no.startswith("CH-") and typ == "tryout_issue" and rnd == "2" and bill == "true" and amt == "1500000" and est == "180" and st == "open", row
    expect(a.locator("[data-status]:visible").first).to_have_attribute("data-status", "open")

    # ── 3) 재작업 공정 추가 → 공정표 맨 뒤, 변경은 '처리중'
    max_seq = int(sql(f"select max(seq) from mold_tasks where mold_id = '{mold}'"))
    proc_name = sql(f"select name from processes where company_id = '{cid}' and active order by sort limit 1")
    a.locator("#rw-process:visible").select_option(label=proc_name)
    a.locator("#rw-hours:visible").fill("2")
    a.get_by_role("button", name="재작업 공정 추가").click()
    a.wait_for_url(re.compile(r"done=rework"))
    expect(a.get_by_test_id("rework-row").locator("visible=true")).to_have_count(1)
    rw = sql(f"select id || '|' || seq || '|' || planned_minutes from mold_tasks where change_record_id = '{ch}'")
    rw_id, rw_seq, rw_min = rw.split("|")
    assert int(rw_seq) > max_seq and rw_min == "120", rw
    assert sql(f"select status from change_records where id = '{ch}'") == "in_progress"

    # ── 4) 재작업 공정 작업일보 90분 → 실제 추가 시간·내부 원가 자동
    worker = sql(f"select id from workers where company_id = '{cid}' and active order by sort limit 1")
    sql(f"insert into work_logs (company_id, mold_task_id, mold_id, worker_id, started_at, ended_at, work_minutes, result, source) "
        f"values ('{cid}', '{rw_id}', '{mold}', '{worker}', now() - interval '2 hours', now() - interval '30 minutes', 90, 'done', 'pc')")
    rate = int(sql(
        f"select coalesce((select rate_per_hour from labor_rates where company_id = '{cid}' and target_type = 'process' "
        f"and target_id = (select process_id from mold_tasks where id = '{rw_id}') and effective_from <= (now() at time zone 'Asia/Seoul')::date "
        f"order by effective_from desc limit 1), (select rate_per_hour from labor_rates where company_id = '{cid}' and target_type = 'company' "
        f"and effective_from <= (now() at time zone 'Asia/Seoul')::date order by effective_from desc limit 1), 0)"))
    cost = round(90 * rate / 60)
    a.reload()
    expect(a.get_by_test_id("change-hours").locator("visible=true")).to_contain_text("3시간 / 1.5시간")
    if cost:
        expect(a.get_by_test_id("change-cost").locator("visible=true")).to_contain_text(won(cost))
    shot(a, "m4b-02-change-detail")

    # ── 5) 미청구 합계 카드 (빨강) → 누르면 미청구만
    a.goto(f"{BASE}/changes")
    card = a.get_by_test_id("ch-kpi-unbilled").locator("visible=true")
    expect(card).to_contain_text(won(unbilled_before + 1500000))
    shot(a, "m4b-03-changes-list")
    card.click()
    a.wait_for_url(re.compile(r"bill=unbilled"))
    expect(a.locator(f"[data-testid=change-row][data-change='{no}']:visible")).to_be_visible()
    expect(a.locator("[data-testid=change-row]:visible [data-bill=billed]")).to_have_count(0)

    # ── 6) 청구 완료 → 미청구에서 빠짐, 청구일 자동
    a.goto(f"{BASE}/changes/{ch}")
    a.locator("#ch-billed:visible").check()
    a.get_by_role("button", name="저장").locator("visible=true").click()
    a.wait_for_url(re.compile(rf"{BASE}/changes/{ch}\?done=saved"))
    assert sql(f"select billed and billed_on is not null from change_records where id = '{ch}'") == "t"
    a.goto(f"{BASE}/changes")
    expect(a.get_by_test_id("ch-kpi-unbilled").locator("visible=true")).to_contain_text(won(unbilled_before))

    # ── 7) 완료 처리
    a.goto(f"{BASE}/changes/{ch}")
    a.get_by_role("button", name="완료 처리").click()
    a.wait_for_url(re.compile(r"done=done"))
    assert sql(f"select status || '|' || (done_at is not null) from change_records where id = '{ch}'") == "done|true"
    expect(a.get_by_role("button", name="재작업 공정 추가")).to_have_count(0)

    # ── 8) 금형 상세 '변경이력' 탭
    a.goto(f"{BASE}/molds/{mold}?tab=changes")
    expect(a.locator(f"[data-testid=change-row][data-change='{no}']:visible")).to_be_visible()

    # ── 9) ★ 금형 납기 12/20 → 12/24 를 화면에서 바꾸면 '누가, 언제, 납기 12/20 → 12/24' 가 남는다
    a.goto(f"{BASE}/molds/{mold}")
    a.locator("#m-due:visible").fill("2026-12-24")
    a.locator("form:visible", has=a.locator("#m-due")).get_by_role("button", name="저장").click()
    expect(a.locator("#m-due:visible")).to_have_value("2026-12-24")
    for _ in range(20):
        if sql(f"select due_date from molds where id = '{mold}'") == "2026-12-24":
            break
        a.wait_for_timeout(250)
    a.get_by_test_id("audit-link").locator("visible=true").click()
    a.wait_for_url(re.compile(rf"{BASE}/settings/audit\?table=molds&row={mold}"))
    change = a.locator("[data-testid=audit-change][data-field=due_date]:visible").first
    expect(change).to_contain_text("납기")
    expect(change).to_contain_text("2026-12-20")
    expect(change).to_contain_text("2026-12-24")
    first = a.locator("[data-testid=audit-row]:visible", has=a.locator("[data-field=due_date]")).first
    admin_name = sql("select name from profiles where email = 'admin@daesung.test'")
    expect(first).to_contain_text(admin_name)
    expect(first).to_contain_text(mold_no)
    shot(a, "m4b-04-audit-mold")

    # ── 10) 전체 변경 기록: 설정 메뉴 → 대상 '변경이력' 으로 거르기
    a.goto(f"{BASE}/settings")
    a.get_by_role("link", name=re.compile("변경 기록")).click()
    a.wait_for_url(f"{BASE}/settings/audit")
    a.locator("select[name=table]:visible").select_option("change_records")
    a.get_by_role("button", name="찾기").locator("visible=true").click()
    a.wait_for_url(re.compile(r"table=change_records"))
    rows = a.locator("[data-testid=audit-row]:visible")
    expect(rows.first).to_be_visible()
    expect(a.locator("[data-testid=audit-row]:visible[data-table=change_records]", has_text=no).first).to_be_visible()
    # 상태 값은 한국어로 (처리중 → 완료)
    expect(a.locator("[data-testid=audit-change][data-field=status]:visible", has_text="완료").first).to_be_visible()
    shot(a, "m4b-05-audit-all")

    # ── 11) 발주·수주 상세에도 [변경 기록] 버튼
    po = sql(f"select id from purchase_orders where company_id = '{cid}' limit 1")
    if po:
        a.goto(f"{BASE}/procurement/{po}")
        expect(a.get_by_test_id("audit-link").locator("visible=true")).to_be_visible()
    order = sql(f"select order_id from molds where id = '{mold}'")
    a.goto(f"{BASE}/orders/{order}")
    expect(a.get_by_test_id("audit-link").locator("visible=true")).to_be_visible()

    # ── 12) CSV
    r = a.request.get(f"{BASE}/changes/export?type=tryout_issue")
    assert r.status == 200, r.status
    body = r.text()
    assert "번호" in body.splitlines()[0] and no in body, body[:300]

    # ── 13) 사무(manager)도 변경이력을 본다
    w = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ko-KR").new_page()
    login(w, "manager@daesung.test", "test1234b")
    w.goto(f"{BASE}/changes")
    expect(w.get_by_test_id("change-table").locator("visible=true")).to_be_visible()

    assert not errors, errors
    browser.close()

print("e2e_m4b OK")
