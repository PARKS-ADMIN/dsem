"""M4 3부 원가·임률(S70·S71·S72) 끝-끝 테스트. e2e_m4b.py 다음에 돌린다.
임률 설정(설비 60,000원) → ★ 작업일보 120분 저장 → 내부공정비 +120,000원 → 내일부터 임률 인상해도 과거 원가 그대로
→ 원가 목록의 금액 = 근거 탭 합계 → 기타 비용 추가 → 예상 최종원가 > 수주금액 빨강 → 금형 원가 탭 → CSV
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


def num(text):
    m = re.search(r"-?[\d,]+", text)
    return int(m.group(0).replace(",", "")) if m else 0


cid = sql("select id from companies where name like '%대성%' limit 1")
mold_no = sql("select mold_no from molds where mold_no like 'DS-%-002' limit 1")
mold = sql(f"select id from molds where mold_no = '{mold_no}'")
eq = sql(f"select id from equipment where company_id = '{cid}' and active order by code limit 1")
eq_label = sql(f"select code || ' ' || name from equipment where id = '{eq}'")
task = sql(f"select id from mold_tasks where mold_id = '{mold}' and status <> 'cancelled' and not is_outsourced order by seq limit 1")
worker = sql(f"select id from workers where company_id = '{cid}' and active order by sort limit 1")
today = sql("select (now() at time zone 'Asia/Seoul')::date")
tomorrow = sql("select (now() at time zone 'Asia/Seoul')::date + 1")
# 이전 실행 정리: 테스트 작업일보·기타 비용·이 설비 임률
sql(f"delete from work_logs where company_id = '{cid}' and note = 'E2E 원가'")
sql(f"delete from cost_adjustments where company_id = '{cid}' and memo like 'E2E %'")
sql(f"delete from labor_rates where company_id = '{cid}' and target_type = 'equipment' and target_id = '{eq}'")
sql(f"insert into mold_finance (mold_id, company_id, contract_amount) values ('{mold}', '{cid}', 50000000) "
    f"on conflict (mold_id) do update set contract_amount = 50000000, target_cost = null")

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    errors = []
    c = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR")
    a = c.new_page()
    a.on("dialog", lambda d: d.accept())
    a.on("pageerror", lambda e: errors.append(str(e)))
    login(a, "admin@daesung.test", "newpass123")

    def list_row():
        a.goto(f"{BASE}/costs?status=all&q={mold_no}")
        return a.locator(f"[data-testid=cost-row][data-mold='{mold_no}']:visible")

    def rate_row():
        return a.locator(f"[data-testid=rate-row][data-target='equipment:{eq}']:visible")

    def cell(row, k):
        return num(row.get_by_test_id(f"cell-{k}").inner_text())

    # ── 1) 임률 설정: 설비 임률 60,000원, 1월 1일부터
    a.goto(f"{BASE}/settings")
    a.get_by_role("link", name=re.compile("임률")).click()
    a.wait_for_url(f"{BASE}/settings/rates")
    rate_row().get_by_label(re.compile("^새 임률")).fill("60000")
    rate_row().get_by_label(re.compile("^적용 시작일")).fill("2026-01-01")
    a.get_by_role("button", name="저장").locator("visible=true").click()
    expect(a.get_by_text("1개 임률을 저장했습니다.")).to_be_visible()
    expect(a.locator(f"[data-testid=rate-row][data-target='equipment:{eq}']:visible")).to_contain_text("60,000")
    assert sql(f"select rate_per_hour || '|' || effective_from from labor_rates where target_id = '{eq}'") == "60000|2026-01-01"

    # ── 2) ★ 작업일보(그 설비, 120분)를 저장하면 내부공정비가 120,000원 늘어난다
    before = cell(list_row(), "internal")
    sql(f"insert into work_logs (company_id, mold_task_id, mold_id, worker_id, equipment_id, started_at, ended_at, work_minutes, result, source, note) "
        f"values ('{cid}', '{task}', '{mold}', '{worker}', '{eq}', now() - interval '3 hours', now() - interval '1 hour', 120, 'partial', 'pc', 'E2E 원가')")
    row = list_row()
    after = cell(row, "internal")
    assert after - before == 120000, (before, after)
    shot(a, "m4c-01-costs-list")

    # ── 3) 내일부터 임률 90,000원 → 오늘 작업일보 원가는 그대로, '예정' 표시
    a.goto(f"{BASE}/settings/rates")
    rate_row().get_by_label(re.compile("^새 임률")).fill("90000")
    rate_row().get_by_label(re.compile("^적용 시작일")).fill(tomorrow)
    a.get_by_role("button", name="저장").locator("visible=true").click()
    expect(a.get_by_text("1개 임률을 저장했습니다.")).to_be_visible()
    expect(a.locator(f"[data-testid=rate-row][data-target='equipment:{eq}']:visible")).to_contain_text(f"{tomorrow}부터 90,000")
    expect(a.get_by_test_id("rate-history").locator("visible=true")).to_contain_text("예정")
    shot(a, "m4c-02-rates")
    assert cell(list_row(), "internal") == after, "과거 원가가 바뀜"

    # ── 4) 목록의 금액 = 원가 상세 근거 탭 합계 (재료·외주·내부·기타)
    row = list_row()
    listed = {k: cell(row, k) for k in ["material", "outsourcing", "internal", "other"]}
    for k, v in listed.items():
        row = list_row()
        row.get_by_test_id(f"cell-{k}").get_by_role("link").click()
        a.wait_for_url(re.compile(rf"{BASE}/costs/{mold}\?tab={k}"))
        expect(a.get_by_test_id("evidence-sum").locator("visible=true")).to_have_text(f"{v:,}")
    # 내부공정 근거에 방금 작업일보(적용 임률 60,000, 120,000원)
    a.goto(f"{BASE}/costs/{mold}?tab=internal")
    expect(a.locator("[data-testid=evidence-row]:visible", has_text=eq_label.split(" ", 1)[1]).filter(has_text="120,000").first).to_be_visible()

    # ── 5) 기타 비용 추가 → 기타 칸 +150,000
    a.goto(f"{BASE}/costs/{mold}?tab=other")
    a.locator("#adj-amount:visible").fill("150000")
    a.locator("#adj-memo:visible").fill("E2E 운송비")
    a.get_by_role("button", name="기타 비용 추가").click()
    expect(a.get_by_text("기타 비용을 추가했습니다.")).to_be_visible()
    expect(a.locator("[data-testid=evidence-row]:visible", has_text="E2E 운송비")).to_be_visible()
    shot(a, "m4c-03-cost-detail")
    assert cell(list_row(), "other") == listed["other"] + 150000

    # ── 6) 예상 최종원가 > 수주금액 → 빨강
    sql(f"update mold_finance set contract_amount = 1000 where mold_id = '{mold}'")
    row = list_row()
    expect(row.locator("[data-over]").first).to_have_attribute("data-over", "1")
    expect(row.locator("[data-ratio]").first).to_have_attribute("data-ratio", "bad")
    shot(a, "m4c-04-costs-over")

    # ── 7) 금형 상세 '원가' 탭
    a.goto(f"{BASE}/molds/{mold}?tab=cost")
    expect(a.get_by_test_id("cost-total").locator("visible=true")).to_be_visible()
    expect(a.get_by_test_id("cost-forecast").locator("visible=true").locator("[data-over]")).to_have_attribute("data-over", "1")

    # ── 8) CSV
    r = a.request.get(f"{BASE}/costs/export?status=all")
    assert r.status == 200, r.status
    assert "내부공정비" in r.text().splitlines()[0] and mold_no in r.text()

    # 수주금액 되돌리기
    sql(f"update mold_finance set contract_amount = 50000000 where mold_id = '{mold}'")
    assert not errors, errors
    browser.close()

print("e2e_m4c OK")
