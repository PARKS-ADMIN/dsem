"""M4 1부 조달(S52·S53) 끝-끝 테스트. e2e_m3b.py 다음에 돌린다.
파트리스트에서 부품 5개 선택 → 발주 화면 품목 자동 채움 → 확정 → 발주서 인쇄 → 부분입고 → 입고완료(부품 '입고')
공정 [외주로 전환] → 외주가공 발주 → 입고완료 시 공정 '완료' → 작성 중 저장·수정 → 납기 경과 빨강·홈 카드·알림 → 취소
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


def lab(page, name):
    """aria-label/라벨이 정확히 name 인 보이는 칸 (숨겨진 이전 화면 제외)"""
    return page.get_by_label(name, exact=True).locator("visible=true").first


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


# ── 준비: 거래처 2곳, 금형 1개에 구매 부품 5개 (화면에서 고를 대상)
cid = sql("select id from companies where name like '%대성%' limit 1")
sql("update work_logs set ended_at = now(), result = 'partial' where ended_at is null")
mold_no = sql("select mold_no from molds where mold_no like 'DS-%-002' limit 1")
mold = sql(f"select id from molds where mold_no = '{mold_no}'")
sql(f"insert into partners (company_id, name, is_supplier) select '{cid}', '대구특수강', true where not exists (select 1 from partners where company_id = '{cid}' and name = '대구특수강')")
sql(f"insert into partners (company_id, name, is_outsourcer) select '{cid}', '성서열처리', true where not exists (select 1 from partners where company_id = '{cid}' and name = '성서열처리')")
# 이전 실행이 남긴 테스트 부품·발주 정리
sql(f"delete from purchase_orders where company_id = '{cid}' and supplier_id in (select id from partners where company_id = '{cid}' and name in ('대구특수강', '성서열처리'))")
sql(f"delete from mold_parts where mold_id = '{mold}' and sort >= 100")
for k, (name, spec, qty) in enumerate([("상형 소재", "SKD11 600x400x150", 1), ("하형 소재", "SKD11 600x400x180", 1),
                                         ("가이드 포스트", "Ø32x200", 4), ("가이드 부시", "Ø32", 4), ("스프링", "SWF 40x100", 8)]):
    sql(f"insert into mold_parts (company_id, mold_id, name, spec, qty, source, sort) values ('{cid}', '{mold}', '{name}', '{spec}', {qty}, 'buy', {100 + k})")
# 외주로 맡길 대기 공정 (이전 실행 것은 지우고 새로)
sql(f"delete from mold_tasks where mold_id = '{mold}' and seq >= 90")
proc = sql(f"select id from processes where company_id = '{cid}' and name like '%열처리%' limit 1")
task = sql(f"insert into mold_tasks (company_id, mold_id, process_id, seq, planned_minutes) values ('{cid}', '{mold}', '{proc}', 90, 480) returning id")
task_proc = sql(f"select p.name from mold_tasks t join processes p on p.id = t.process_id where t.id = '{task}'")
today = sql("select (now() at time zone 'Asia/Seoul')::date")
tomorrow = sql("select (now() at time zone 'Asia/Seoul')::date + 1")

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    errors = []
    c = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR")
    a = c.new_page()
    a.on("dialog", lambda d: d.accept())
    a.on("pageerror", lambda e: errors.append(str(e)))
    login(a, "admin@daesung.test", "newpass123")

    # ── 1) 파트리스트에서 5개 선택 → [선택 부품 발주 만들기]
    a.goto(f"{BASE}/molds/{mold}?tab=parts")
    for name in ["상형 소재", "하형 소재", "가이드 포스트", "가이드 부시", "스프링"]:
        row = a.locator("tr", has=a.locator(f"input[value='{name}']")).first
        row.locator("input[type=checkbox]").check()
    a.get_by_role("link", name="선택 부품 발주 만들기 (5)").click()
    a.wait_for_url(re.compile(rf"{BASE}/procurement/new\?"))
    rows = a.get_by_test_id("po-item-row")
    expect(rows).to_have_count(5)
    expect(lab(a, "품명 1")).to_have_value("상형 소재")
    expect(lab(a, "수량 3")).to_have_value("4")
    expect(a.locator("#po-mold:visible")).to_have_value(mold)

    a.locator("#po-supplier:visible").select_option(label="대구특수강")
    a.locator("#po-due:visible").fill(tomorrow)
    for i, price in enumerate([1200000, 1300000, 25000, 15000, 3000], start=1):
        lab(a, f"단가(원) {i}").fill(str(price))
    # 1,200,000 + 1,300,000 + 4×25,000 + 4×15,000 + 8×3,000 = 2,684,000
    expect(a.get_by_test_id("po-supply")).to_have_text("2,684,000")
    a.get_by_role("button", name="저장하고 발주 확정").click()
    a.wait_for_url(re.compile(rf"{BASE}/procurement/[0-9a-f-]+\?done=confirmed"))
    po1 = a.url.split("/procurement/")[1].split("?")[0]
    po1_no = sql(f"select po_no from purchase_orders where id = '{po1}'")
    expect(a.get_by_text("발주를 확정했습니다")).to_be_visible()
    expect(a.locator("[data-status=ordered]")).to_be_visible()
    expect(a.locator("[data-due=soon]")).to_be_visible()  # 납기 내일 = 노랑
    assert sql(f"select count(*) from mold_parts where mold_id = '{mold}' and sort >= 100 and status = 'ordered'") == "5"
    assert sql(f"select supply_amount || '/' || vat_amount from purchase_orders where id = '{po1}'") == "2684000/268400"
    shot(a, "m4_01_po_confirmed")

    # ── 2) 발주서 인쇄(PDF)
    a.goto(f"{BASE}/procurement/{po1}/print")
    sheet = a.get_by_test_id("po-sheet")
    expect(sheet).to_contain_text("발주서")
    expect(sheet).to_contain_text("(주)대성엔지니어링")
    expect(sheet).to_contain_text("대구특수강")
    expect(sheet).to_contain_text("가이드 포스트")
    expect(sheet).to_contain_text(tomorrow)
    expect(sheet).to_contain_text("2,952,400")  # 부가세 포함 합계
    shot(a, "m4_02_po_print")

    # ── 3) 부분입고 → 입고완료
    a.goto(f"{BASE}/procurement/{po1}")
    lab(a, "이번 입고 수량 스프링").fill("3")
    a.get_by_role("button", name="입고 처리").click()
    expect(a.get_by_text("입고 처리했습니다.")).to_be_visible()
    expect(a.locator("[data-status=partial]")).to_be_visible()
    assert sql(f"select status from mold_parts where mold_id = '{mold}' and name = '스프링' and sort >= 100") == "ordered"
    assert sql(f"select status from mold_parts where mold_id = '{mold}' and name = '상형 소재' and sort >= 100") == "received"
    # 남은 5개 입고 (기본값 = 남은 수량)
    expect(lab(a, "이번 입고 수량 스프링")).to_have_value("5")
    a.get_by_role("button", name="입고 처리").click()
    expect(a.locator("[data-status=received]")).to_be_visible()
    assert sql(f"select count(*) from mold_parts where mold_id = '{mold}' and sort >= 100 and status = 'received'") == "5"
    expect(a.get_by_role("button", name="발주 취소")).to_have_count(0)
    shot(a, "m4_03_po_received")

    # ── 4) 공정 [외주로 전환] → 외주가공 발주 → 입고완료 시 공정 완료
    a.goto(f"{BASE}/molds/{mold}?tab=process")
    n = int(sql(f"select count(*) from mold_tasks where mold_id = '{mold}' and seq < (select seq from mold_tasks where id = '{task}')")) + 1
    lab(a, f"외주로 맡길 공정 선택 {n}").check()
    a.get_by_role("link", name="외주로 전환 (1)").click()
    a.wait_for_url(re.compile(rf"{BASE}/procurement/new\?"))
    expect(a.locator("#po-type:visible")).to_have_value("outsourcing")
    expect(lab(a, "연결 공정 1")).to_have_value(task)
    a.locator("#po-supplier:visible").select_option(label="성서열처리")
    lab(a, "단가(원) 1").fill("350000")
    a.get_by_role("button", name="저장하고 발주 확정").click()
    a.wait_for_url(re.compile(rf"{BASE}/procurement/[0-9a-f-]+\?done=confirmed"))
    po2 = a.url.split("/procurement/")[1].split("?")[0]
    assert sql(f"select is_outsourced from mold_tasks where id = '{task}'") == "t"
    a.get_by_role("button", name="입고 처리").click()
    expect(a.locator("[data-status=received]")).to_be_visible()
    assert sql(f"select status from mold_tasks where id = '{task}'") == "done", "외주 공정이 완료되지 않음"
    assert sql(f"select actual_end is not null from mold_tasks where id = '{task}'") == "t"
    a.goto(f"{BASE}/molds/{mold}?tab=process")
    assert sql(f"select actual_end is not null from mold_tasks where id = '{task}'") == "t", "진척 재계산이 외주 실적을 지움"

    # 금형 조달 탭에 두 발주
    a.goto(f"{BASE}/molds/{mold}?tab=procurement")
    expect(a.get_by_test_id("po-row")).to_have_count(2)
    shot(a, "m4_04_mold_tab")

    # ── 5) 작성 중으로 저장 → 고쳐서 확정
    a.goto(f"{BASE}/procurement")
    a.get_by_role("link", name="+ 발주 등록").click()
    a.locator("#po-type:visible").select_option("standard_part")
    a.locator("#po-supplier:visible").select_option(label="대구특수강")
    lab(a, "품명 1").fill("육각 볼트 M12")
    lab(a, "수량 1").fill("100")
    lab(a, "단가(원) 1").fill("120")
    a.get_by_role("button", name="작성 중으로 저장").click()
    a.wait_for_url(re.compile(rf"{BASE}/procurement/[0-9a-f-]+\?done=saved"))
    po3 = a.url.split("/procurement/")[1].split("?")[0]
    expect(a.get_by_text("아직 확정하지 않은 발주입니다")).to_be_visible()
    lab(a, "단가(원) 1").fill("150")
    a.get_by_role("button", name="저장하고 발주 확정").click()
    a.wait_for_url(re.compile(rf"{BASE}/procurement/{po3}\?done=confirmed"))
    assert sql(f"select supply_amount || '/' || status from purchase_orders where id = '{po3}'") == "15000/ordered"

    # ── 6) 납기 지남 → 목록 빨강, 홈 카드, 알림
    sql(f"update purchase_orders set order_date = current_date - 10, due_date = current_date - 2, overdue_notified_on = null where id = '{po3}'")
    a.goto(f"{BASE}/")
    expect(a.get_by_test_id("home-overdue-po")).to_have_text("1건")
    a.goto(f"{BASE}/procurement")
    po3_no = sql(f"select po_no from purchase_orders where id = '{po3}'")
    expect(a.locator(f"[data-testid=po-row][data-po='{po3_no}'] [data-due=late]")).to_be_visible()
    expect(a.locator(f"[data-testid=po-row][data-po='{po1_no}']")).to_have_count(0)  # 입고 끝난 건 기본 목록에 없음
    lab(a, "입고 끝난 발주·취소도 보기").check()
    a.get_by_role("button", name="찾기").click()
    expect(a.locator(f"[data-testid=po-row][data-po='{po1_no}']")).to_be_visible()
    shot(a, "m4_05_list")
    assert sql(f"select count(*) from notifications where type = 'po_overdue' and link = '/procurement/{po3}'") != "0", "납기 경과 알림 없음"
    a.goto(f"{BASE}/notifications")
    expect(a.get_by_text(f"납기 지난 발주 {po3_no}").first).to_be_visible()

    # 엑셀 내려받기
    r = a.request.get(f"{BASE}/procurement/export?all=1")
    assert r.status == 200 and "발주번호" in r.text() and po1_no in r.text()
    a.goto(f"{BASE}/procurement")
    a.get_by_role("tab", name="외주가공").click()
    a.wait_for_url(f"{BASE}/procurement?tab=outsourcing")
    expect(a.get_by_test_id("po-row")).to_have_count(0)  # 외주는 입고완료라 기본 목록엔 없음

    # ── 7) 취소 → 홈 카드 0건
    a.goto(f"{BASE}/procurement/{po3}")
    a.get_by_role("button", name="발주 취소").click()
    expect(a.locator("[data-status=cancelled]")).to_be_visible()
    a.goto(f"{BASE}/")
    expect(a.get_by_test_id("home-overdue-po")).to_have_text("0건")

    # 경영자 메뉴에 조달이 보이고, 메뉴 M4 표시 없음
    expect(a.get_by_role("navigation").get_by_role("link", name="조달", exact=True).first).to_be_visible()
    assert not errors, errors
    browser.close()
print("OK e2e_m4")
