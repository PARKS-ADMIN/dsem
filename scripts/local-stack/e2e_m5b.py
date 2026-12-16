"""M5 2부 경영자 리포트(S90) 끝-끝 테스트. e2e_m5.py 다음에 돌린다.
이번 달 KPI 8개 = DB 합계 → 올해·지난달·직접 선택으로 바뀜 → 요약에 지연 금형 번호·미청구·가동률 최저 설비
→ KPI·그림을 누르면 같은 조건의 근거 화면 → PDF(A4 가로 2장 이하) → 엑셀(CSV) → 경영진은 보기만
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
today = sql("select (now() at time zone 'Asia/Seoul')::date")
month_from = today[:8] + "01"
year_from = today[:5] + "01-01"


def sales_sum(f, t):
    return int(sql(f"select coalesce(sum(supply_amount),0) from sales where company_id='{cid}' and status='normal' and sales_date between '{f}' and '{t}'"))


def orders_sum(f, t):
    return int(sql(f"select coalesce(sum(amount),0) from orders where company_id='{cid}' and status<>'cancelled' and order_date between '{f}' and '{t}'"))


# 지연 금형 하나를 확실히 만든다 (진행 중 금형 신호를 빨강으로, 끝나면 되돌림)
late = sql(f"select id||'|'||mold_no||'|'||coalesce(signal::text,'') from molds where company_id='{cid}' and status not in ('done','delivered','cancelled') order by due_date nulls last, mold_no limit 1").split("|")
late_id, late_no, late_signal = late
sql(f"update molds set signal='red' where id='{late_id}'")
manager_uid = sql("select id from auth.users where email='manager@daesung.test'")
manager_role = sql(f"select role from memberships where user_id='{manager_uid}' and company_id='{cid}'")

try:
    with sync_playwright() as p:
        chrome = os.environ.get("CHROME_PATH")
        browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
        errors = []
        c = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", accept_downloads=True)
        a = c.new_page()
        a.on("pageerror", lambda e: errors.append(str(e)))
        login(a, "admin@daesung.test", "newpass123")

        # ── 1) 메뉴 → 이번 달: KPI 8개, 매출·수주 = DB
        a.get_by_role("link", name="경영자 리포트").locator("visible=true").first.click()
        a.wait_for_url(re.compile(r"/report"))
        kpis = a.get_by_test_id("kpis").locator("visible=true")
        expect(kpis.locator(":scope > [data-testid^=kpi-]")).to_have_count(8)
        kv = lambda k: num(a.get_by_test_id(f"kpi-{k}").locator("visible=true").get_by_test_id("kpi-value").inner_text())
        assert kv("sales") == sales_sum(month_from, today), (kv("sales"), sales_sum(month_from, today))
        assert kv("orders") == orders_sum(month_from, today)
        expect(a.get_by_test_id("kpi-sales").locator("visible=true").get_by_test_id("kpi-compare")).to_contain_text("전월")
        expect(a.get_by_test_id("kpi-sales").locator("visible=true").get_by_test_id("kpi-compare")).to_contain_text("전년 동기")
        # 요약: 지연 금형 번호, 미청구 추가비용(있으면), 가동률 최저 설비
        summary = a.get_by_test_id("summary").locator("visible=true")
        expect(summary).to_contain_text(late_no)
        warn = a.get_by_test_id("warnings").locator("visible=true")
        if warn.count() and "청구하지 않은" in warn.inner_text():
            expect(summary).to_contain_text("청구하지 않은 추가비용")
        expect(summary).to_contain_text("가동률이 가장 낮은 설비")
        for chart in ["monthly", "customers", "profit", "util", "changes"]:
            expect(a.get_by_test_id(f"chart-{chart}").locator("visible=true")).to_have_count(1)
        shot(a, "m5b_report_month")

        # ── 2) 기간 바꾸기: 올해 → 매출 = 올해 합계, 지난달, 직접 선택
        a.get_by_test_id("period-year").locator("visible=true").click()
        a.wait_for_url(re.compile(r"period=year"))
        expect(a.get_by_test_id("period-label").locator("visible=true")).to_contain_text(f"{today[:4]}년")
        assert kv("sales") == sales_sum(year_from, today)
        a.get_by_test_id("period-last_month").locator("visible=true").click()
        a.wait_for_url(re.compile(r"period=last_month"))
        lm_from = sql("select to_char(date_trunc('month', current_date at time zone 'Asia/Seoul') - interval '1 month', 'YYYY-MM-DD')")
        lm_to = sql("select to_char(date_trunc('month', current_date at time zone 'Asia/Seoul') - interval '1 day', 'YYYY-MM-DD')")
        assert kv("sales") == sales_sum(lm_from, lm_to)
        c_from = sql("select (now() at time zone 'Asia/Seoul')::date - 100")
        a.get_by_label("시작일").locator("visible=true").fill(c_from)
        a.get_by_label("종료일").locator("visible=true").fill(today)
        a.get_by_role("button", name="보기").locator("visible=true").click()
        a.wait_for_url(re.compile(r"period=custom"))
        expect(a.get_by_test_id("period-label").locator("visible=true")).to_contain_text(f"{c_from} ~ {today}")
        assert kv("sales") == sales_sum(c_from, today)
        shot(a, "m5b_report_custom")

        # ── 3) 근거 화면: 매출액 → 같은 기간 매출 내역, 지연 → 지연 금형, 가동률 행 → 설비 상세
        a.get_by_test_id("kpi-sales").locator("visible=true").click()
        a.wait_for_url(re.compile(rf"/sales\?tab=ledger&from={c_from}&to={today}"))
        a.go_back()
        a.get_by_test_id("kpi-molds").locator("visible=true").click()
        a.wait_for_url(re.compile(r"/molds\?late=1"))
        a.go_back()
        a.wait_for_url(re.compile(r"/report"))
        util_rows = a.get_by_test_id("util-row").locator("visible=true")
        if util_rows.count() > 0:
            util_rows.first.get_by_role("link").click()
            a.wait_for_url(re.compile(r"/equipment/[0-9a-f-]{36}"))
            a.go_back()
        profit_rows = a.get_by_test_id("profit-row").locator("visible=true")
        if profit_rows.count() > 0:
            profit_rows.first.get_by_role("link").click()
            a.wait_for_url(re.compile(r"/costs/[0-9a-f-]{36}"))
            a.go_back()

        # ── 4) PDF: 인쇄 화면은 A4 가로, 2장 이하
        a.goto(f"{BASE}/report?period=month")
        with a.expect_popup() as pop:
            a.get_by_test_id("report-pdf").locator("visible=true").click()
        pr = pop.value
        pr.wait_for_load_state()
        expect(pr.get_by_test_id("print-page")).to_have_count(2)
        expect(pr.get_by_test_id("summary")).to_contain_text(late_no)
        shot(pr, "m5b_report_print")
        pdf = pr.pdf(prefer_css_page_size=True, print_background=True)
        pages = len(re.findall(rb"/Type\s*/Page[^s]", pdf))
        assert 1 <= pages <= 2, f"PDF {pages}쪽"
        box = re.search(rb"/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)", pdf)
        assert box and float(box.group(1)) > float(box.group(2)), "가로 방향이 아님"
        print("pdf pages", pages)
        pr.close()

        # ── 5) 엑셀(CSV)
        with a.expect_download() as dl:
            a.get_by_test_id("report-excel").locator("visible=true").click()
        text = open(dl.value.path(), encoding="utf-8-sig").read()
        assert "[핵심 지표]" in text and "[설비별 가동률]" in text and late_no in text, text[:300]
        assert dl.value.suggested_filename.endswith(".csv")

        # ── 6) 경영진: 리포트는 보고, 바꾸는 화면은 못 들어감
        sql(f"update memberships set role='executive' where user_id='{manager_uid}' and company_id='{cid}'")
        e = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR").new_page()
        e.on("pageerror", lambda x: errors.append(str(x)))
        login(e, "manager@daesung.test", "test1234b")
        e.goto(f"{BASE}/report")
        expect(e.get_by_test_id("kpis").locator("visible=true")).to_be_visible()
        e.goto(f"{BASE}/sales/new")
        expect(e.get_by_role("button", name="매출 저장")).to_have_count(0)
        shot(e, "m5b_exec_sales_new")

        assert not errors, errors
        browser.close()
finally:
    sql(f"update molds set signal={'null' if late_signal == '' else repr(late_signal)} where id='{late_id}'")
    if manager_role:
        sql(f"update memberships set role='{manager_role}' where user_id='{manager_uid}' and company_id='{cid}'")

print("OK m5b")
