"""M5 1부 매출·수금·미수(S20·S22·S23·S24·S25) 끝-끝 테스트. e2e_m4c.py 다음에 돌린다.
수주 상세 [매출 등록](세액 10% 자동) → 70일 전 매출 하나 더 → 미수금 탭 61~90일 구간
→ ★ 수금 1건을 두 매출에 나눠 배분(오래된 것부터) → 미수금이 맞게 줄어듦 → 미수보다 많이 배분하면 막힘
→ 수주 목록 매출액·미수금 → 수금된 매출은 취소 못 함 → 수주잔고 → 엑셀 붙여넣기로 수주 2건 → CSV → 수금 삭제하면 미수 복귀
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
order = sql(f"select order_id from molds where mold_no = '{mold_no}'")
order_no = sql(f"select order_no from orders where id = '{order}'")
order_amount = int(sql(f"select amount from orders where id = '{order}'"))
customer = sql(f"select customer_id from orders where id = '{order}'")
customer_name = sql(f"select name from partners where id = '{customer}'")
old_day = sql("select (now() at time zone 'Asia/Seoul')::date - 70")

# 이전 실행 정리
sql(f"delete from payments where company_id = '{cid}' and memo like 'E2E%'")
sql(f"delete from sales where company_id = '{cid}' and memo like 'E2E%'")
sql(f"delete from orders where company_id = '{cid}' and part_name like 'E2E 붙여넣기%'")
sql(f"delete from partners where company_id = '{cid}' and name = 'E2E신규고객'")
other_open = int(sql(f"select coalesce(sum(s.supply_amount + s.vat_amount - coalesce((select sum(amount) from payment_allocations pa where pa.sales_id = s.id), 0)), 0) "
                     f"from sales s join orders o on o.id = s.order_id where s.company_id = '{cid}' and s.status = 'normal' and o.customer_id = '{customer}'"))

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    errors = []
    c = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR")
    a = c.new_page()
    a.on("dialog", lambda d: d.accept())
    a.on("pageerror", lambda e: errors.append(str(e)))
    login(a, "admin@daesung.test", "newpass123")

    def order_outstanding():
        a.goto(f"{BASE}/orders/{order}")
        return num(a.get_by_test_id("order-outstanding").locator("visible=true").inner_text())

    before = order_outstanding()

    # ── 1) 수주 상세 → [매출 등록]: 공급가 넣으면 세액 10% 자동
    a.get_by_role("link", name="+ 매출 등록").locator("visible=true").click()
    a.wait_for_url(re.compile(r"/sales/new\?order="))
    expect(a.locator("#sale-order:visible")).to_have_value(order)
    a.locator("#sale-supply:visible").fill("10000000")
    expect(a.locator("#sale-vat:visible")).to_have_value("1000000")
    expect(a.get_by_test_id("sale-total").locator("visible=true")).to_contain_text("11,000,000")
    a.locator("#sale-memo:visible").fill("E2E 1차")
    a.get_by_role("button", name="매출 저장").locator("visible=true").click()
    a.wait_for_url(re.compile(rf"/orders/{order}\?sale=1"))
    expect(a.get_by_text("매출을 등록했습니다.")).to_be_visible()
    assert num(a.get_by_test_id("order-outstanding").locator("visible=true").inner_text()) == before + 11_000_000

    # ── 2) 70일 전 매출 (세액 직접 고침)
    a.goto(f"{BASE}/sales/new")
    a.locator("#sale-order:visible").select_option(order)
    a.locator("#sale-date:visible").fill(old_day)
    a.locator("#sale-supply:visible").fill("5000000")
    a.locator("#sale-vat:visible").fill("500000")
    a.locator("#sale-memo:visible").fill("E2E 2차")
    a.get_by_role("button", name="매출 저장").locator("visible=true").click()
    a.wait_for_url(re.compile(r"/sales\?tab=ledger&sale=1"))
    assert sql(f"select supply_amount || '|' || vat_amount || '|' || sales_date from sales where memo = 'E2E 2차'") == f"5000000|500000|{old_day}"

    # ── 3) 미수금 탭: 고객사 잔액·61~90일 구간
    a.goto(f"{BASE}/sales?tab=receivables")
    row = a.locator(f"[data-testid=receivable-row][data-customer='{customer_name}']:visible")
    assert num(row.get_by_test_id("balance").inner_text()) == other_open + 16_500_000
    expect(row).to_contain_text("5,500,000")
    shot(a, "m5-01-receivables")

    # ── 4) ★ 수금 1건(12,000,000)을 두 매출에 나눠 배분 — 오래된 매출부터
    row.get_by_role("link", name="+ 수금 등록").click()
    a.wait_for_url(re.compile(r"/sales/payments/new\?customer="))
    a.locator("#pay-amount:visible").fill("12000000")
    a.locator("#pay-memo:visible").fill("E2E 수금")
    old_row = a.locator("[data-testid=alloc-row]:visible").filter(has_text=old_day)
    new_row = a.locator("[data-testid=alloc-row]:visible").filter(has_text="11,000,000")
    if other_open == 0:
        expect(old_row.locator("input")).to_have_value("5500000")
        expect(new_row.locator("input")).to_have_value("6500000")
        expect(a.get_by_test_id("alloc-sum").locator("visible=true")).to_have_text("12,000,000")
    # 미수보다 많이 배분하면 막힌다
    new_row.locator("input").fill("20000000")
    expect(new_row).to_contain_text("미수보다 많습니다")
    expect(a.get_by_role("button", name="수금 저장").locator("visible=true")).to_be_disabled()
    # 다시 직접: 2차 5,500,000 + 1차 6,500,000
    a.get_by_role("button", name="오래된 것부터 채우기").locator("visible=true").click()
    old_row.locator("input").fill("5500000")
    new_row.locator("input").fill("6500000")
    for other in a.locator("[data-testid=alloc-row]:visible").all():
        txt = other.inner_text()
        if old_day not in txt and "11,000,000" not in txt:
            other.locator("input").fill("0")
    expect(a.get_by_test_id("alloc-left").locator("visible=true")).to_have_text("받은 금액을 모두 배분했습니다.")
    shot(a, "m5-02-payment")
    a.get_by_role("button", name="수금 저장").locator("visible=true").click()
    a.wait_for_url(re.compile(r"/sales\?tab=receivables&paid=1"))
    expect(a.get_by_text("수금을 등록했습니다.")).to_be_visible()
    row = a.locator(f"[data-testid=receivable-row][data-customer='{customer_name}']:visible")
    assert num(row.get_by_test_id("balance").inner_text()) == other_open + 4_500_000
    assert sql("select count(*) from payment_allocations pa join payments p on p.id = pa.payment_id where p.memo = 'E2E 수금'") == "2"

    # ── 5) 수주 상세·목록에 매출액·미수금
    assert order_outstanding() == before + 4_500_000
    expect(a.get_by_test_id("payments-table").locator("visible=true")).to_contain_text("12,000,000")
    shot(a, "m5-03-order-detail")
    a.goto(f"{BASE}/orders?status=all&q={order_no}")
    orow = a.locator("tbody tr:visible").filter(has_text=order_no)
    assert num(orow.get_by_test_id("order-receivable").inner_text()) == before + 4_500_000
    assert num(orow.get_by_test_id("order-sales").inner_text()) >= 15_000_000

    # ── 6) 수금된 매출은 취소 못 함 (DB 가 막고 이유를 보여 줌)
    a.goto(f"{BASE}/orders/{order}")
    srow = a.locator("[data-testid=sale-row]:visible").filter(has_text="E2E 1차")
    srow.get_by_role("button", name="취소").click()
    expect(srow.get_by_role("alert")).to_contain_text("수금이 배분된 매출은 취소할 수 없습니다")
    assert sql("select status from sales where memo = 'E2E 1차'") == "normal"

    # ── 7) 수주잔고 = 수주금액 − 매출 공급가
    a.goto(f"{BASE}/sales?tab=backlog")
    brow = a.locator(f"[data-testid=backlog-row][data-order='{order_no}']:visible")
    supply = int(sql(f"select coalesce(sum(supply_amount), 0) from sales where order_id = '{order}' and status = 'normal'"))
    assert num(brow.get_by_test_id("backlog-amount").inner_text()) == order_amount - supply

    # ── 8) 월별 매출
    a.goto(f"{BASE}/sales?tab=monthly")
    expect(a.get_by_test_id("monthly-bars").locator("visible=true")).to_be_visible()
    shot(a, "m5-04-monthly")

    # ── 9) 엑셀에서 붙여넣기: 틀린 줄이 있으면 막히고, 고치면 2건 등록 (새 고객사 자동)
    a.goto(f"{BASE}/orders")
    a.get_by_role("link", name="엑셀에서 붙여넣기").locator("visible=true").click()
    a.wait_for_url(f"{BASE}/orders/paste")
    good = (f"고객사\t수주일\t차종\t품번\t품명\t납기\t금액\n"
            f"{customer_name}\t2026.12.01\tNE1\t65111-E2E\tE2E 붙여넣기 A\t2027-03-31\t30,000,000\n"
            f"E2E신규고객\t\t\t\tE2E 붙여넣기 B\t2027/04/30\t12000000원\n")
    area = a.get_by_label("엑셀에서 복사한 내용")
    area.fill(good + "\t\t\t\t\t2027-13-01\t\n")
    expect(a.locator("[data-testid=paste-row][data-ok='0']:visible")).to_have_count(1)
    save_btn = a.get_by_role("button", name=re.compile(r"^\d+건 등록$")).locator("visible=true")
    expect(save_btn).to_be_disabled()
    area.fill(good)
    expect(a.locator("[data-testid=paste-row][data-ok='1']:visible")).to_have_count(2)
    expect(a.get_by_text("새 고객사").first).to_be_visible()
    shot(a, "m5-05-paste")
    save_btn.click()
    a.wait_for_url(re.compile(r"/orders\?imported=2"))
    expect(a.get_by_text("수주 2건을 등록했습니다.")).to_be_visible()
    assert sql(f"select count(*) from orders where company_id = '{cid}' and part_name like 'E2E 붙여넣기%'") == "2"
    assert sql(f"select o.amount || '|' || o.due_date || '|' || p.is_customer from orders o join partners p on p.id = o.customer_id where o.part_name = 'E2E 붙여넣기 B'") == "12000000|2027-04-30|true"

    # ── 10) CSV
    for tab, head in (("receivables", "미수 잔액"), ("backlog", "수주잔고"), ("ledger", "공급가")):
        r = a.request.get(f"{BASE}/sales/export?tab={tab}")
        assert r.status == 200, (tab, r.status)
        assert head in r.text().splitlines()[0], (tab, r.text()[:200])

    # ── 11) 수금 삭제 → 그만큼 다시 미수, 이제 매출 취소 가능
    a.goto(f"{BASE}/sales?tab=ledger&customer={customer}")
    shot(a, "m5-06-ledger")
    prow = a.locator("[data-testid=payment-row]:visible").filter(has_text="12,000,000")
    prow.get_by_role("button", name="삭제").click()
    expect(a.locator("[data-testid=payment-row]:visible").filter(has_text="12,000,000")).to_have_count(0)
    assert order_outstanding() == before + 16_500_000
    srow = a.locator("[data-testid=sale-row]:visible").filter(has_text="E2E 2차")
    srow.get_by_role("button", name="취소").click()
    expect(a.locator("[data-testid=sale-row][data-status=cancelled]:visible").filter(has_text="취소됨")).to_have_count(1)
    assert order_outstanding() == before + 11_000_000

    assert not errors, errors
    browser.close()

print("e2e_m5 OK")
