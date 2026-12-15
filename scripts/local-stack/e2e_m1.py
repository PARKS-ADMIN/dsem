"""M1 끝-끝 테스트 (수주·금형·파트리스트·도면·템플릿). 먼저 up.sh → e2e_m0.py 를 돌려 회사·사용자를 만든다."""
import os, re, struct, zlib
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
FILES = f"{STACK}/files"
os.makedirs(SHOTS, exist_ok=True)
os.makedirs(FILES, exist_ok=True)


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)
    print("shot", name, page.url)


def png(path, w=40, h=30):
    raw = b"".join(b"\x00" + bytes([200, 60, 60]) * w for _ in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    open(path, "wb").write(data)


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(f"{BASE}/")


png(f"{FILES}/금형사진.png")
open(f"{FILES}/DR-001 도면.step", "w").write("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n")
open(f"{FILES}/DR-001 도면 rev2.step", "w").write("ISO-10303-21;\n/* rev 2 */\nEND-ISO-10303-21;\n")

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    A = browser.new_context(viewport={"width": 1366, "height": 860}, locale="ko-KR", accept_downloads=True)
    a = A.new_page()
    a.on("dialog", lambda d: d.accept())
    errors = []
    a.on("pageerror", lambda e: errors.append(str(e)))
    login(a, "admin@daesung.test", "newpass123")

    # 1) 메뉴에 수주·금형이 열려 있다
    expect(a.get_by_role("link", name="수주").first).to_be_visible()

    # 2) 거래처 (S54)
    a.goto(f"{BASE}/partners")
    a.get_by_role("button", name="거래처", exact=True).click()
    a.get_by_label("거래처명 1").fill("세원정밀")
    a.get_by_role("button", name="저장").click()
    expect(a.get_by_text("저장했습니다").first).to_be_visible()
    shot(a, "m1_01_partners")

    # 3) 수주 등록 (S21) — 새 고객사 바로 추가 + 금형 4개
    a.goto(f"{BASE}/orders/new")
    a.get_by_role("button", name="+ 새 고객사").click()
    a.get_by_label("새 고객사").fill("현대자동차")
    a.get_by_role("button", name="추가", exact=True).click()
    expect(a.locator("#customer")).not_to_have_value("")
    a.fill("#project_name", "NE1")
    a.fill("#part_no", "64311-AA000")
    a.fill("#part_name", "FRT DOOR INNER")
    a.fill("#due_date", "2027-03-31")
    a.fill("#amount", "120000000")
    for i in range(3):  # 첫 줄(OP10)은 처음부터 있다
        a.get_by_role("button", name="금형 추가").click()
    for i in range(1, 5):
        a.get_by_label(f"금형별 금액(원) {i}").fill("30000000")
    expect(a.get_by_text("배분 합계가 수주금액과 같습니다")).to_be_visible()
    shot(a, "m1_02_order_new")
    a.get_by_role("button", name="저장", exact=True).click()
    a.wait_for_url(re.compile(r".*/orders/[0-9a-f-]+\?saved=1"))
    expect(a.get_by_text("수주를 저장했습니다")).to_be_visible()
    order_url = a.url.split("?")[0]
    expect(a.get_by_role("cell", name=re.compile(r"^OP10$"))).to_be_visible()
    shot(a, "m1_03_order_detail")

    # 4) 수주 목록 + 엑셀
    a.goto(f"{BASE}/orders")
    expect(a.get_by_text("FRT DOOR INNER")).to_be_visible()
    with a.expect_download() as dl:
        a.get_by_role("link", name="엑셀 내려받기").click()
    csv = open(dl.value.path(), encoding="utf-8-sig").read()
    assert "FRT DOOR INNER" in csv and "현대자동차" in csv, csv
    shot(a, "m1_04_orders")

    # 5) 수주 수정: 납기를 바꾸면 금형 납기도 따라간다
    a.goto(order_url + "/edit")
    a.fill("#due_date", "2027-04-15")
    a.get_by_role("button", name="저장", exact=True).click()
    a.wait_for_url(re.compile(r".*\?saved=1"))
    expect(a.get_by_text("27-04-15").first).to_be_visible()

    # 6) 금형 목록 (표 / 칸반)
    a.goto(f"{BASE}/molds")
    rows = a.locator("tbody tr")
    expect(rows).to_have_count(4)
    shot(a, "m1_05_molds_table")
    a.get_by_role("link", name="칸반").click()
    a.wait_for_url("**view=kanban**")
    card = a.locator("[data-mold]").first
    mold_no = card.get_attribute("data-mold")
    card.drag_to(a.locator("section[data-status=design]"))
    expect(a.locator("section[data-status=design] [data-mold]")).to_have_count(1)
    a.reload()
    expect(a.locator("section[data-status=design] [data-mold]")).to_have_count(1)
    shot(a, "m1_06_molds_kanban")

    # 7) 금형 상세 (S31) — 개요
    a.goto(f"{BASE}/molds")
    a.get_by_role("link", name=mold_no).click()
    a.wait_for_url(re.compile(r".*/molds/[0-9a-f-]+$"))
    mold_url = a.url
    a.fill("#m-size", "2400 x 1600 x 900")
    a.fill("#m-material", "FC300")
    a.fill("#m-target", "18000000")
    a.get_by_role("button", name="저장", exact=True).click()
    expect(a.get_by_text("저장했습니다").first).to_be_visible()
    a.reload()
    expect(a.locator("#m-size")).to_have_value("2400 x 1600 x 900")
    a.get_by_label("담당자").select_option(label="이반장")
    expect(a.get_by_role("status").get_by_text("저장했습니다")).to_be_visible()
    shot(a, "m1_07_mold_overview")

    # 8) 파트리스트 — 엑셀 30줄 붙여넣기
    a.goto(mold_url + "?tab=parts")
    a.get_by_role("button", name="엑셀에서 붙여넣기").click()
    tsv = "부품번호\t부품명\t재질\t규격\t수량\t구분\n" + "\n".join(
        f"P-{i:03d}\t펀치 {i}\tSKD11\t\"20x30\"\t{i % 3 + 1}\t{'구매' if i % 5 == 0 else '자작'}" for i in range(1, 31))
    a.get_by_label("엑셀에서 붙여넣기").fill(tsv)
    a.get_by_role("button", name="30줄 추가하기").click()
    expect(a.get_by_label("부품명 30")).to_have_value("펀치 30")
    a.get_by_role("button", name="저장", exact=True).click()
    expect(a.get_by_text("파트리스트를 저장했습니다 (30개)")).to_be_visible()
    a.reload()
    expect(a.get_by_label("부품번호 30")).to_have_value("P-030")
    expect(a.get_by_label("구분 5")).to_have_value("buy")
    shot(a, "m1_08_parts")

    # 9) 도면·문서 — 올리기, 리비전, 내려받기
    a.goto(mold_url + "?tab=docs")
    a.get_by_test_id("doc-input").set_input_files([f"{FILES}/DR-001 도면.step", f"{FILES}/금형사진.png"])
    expect(a.get_by_text("금형사진.png").first).to_be_visible(timeout=15000)
    expect(a.get_by_text("DR-001 도면.step").first).to_be_visible()
    row = a.locator("li, tr").filter(has_text="DR-001 도면.step").first
    row.get_by_role("button", name="새 리비전 올리기").click()
    a.get_by_test_id("rev-input").set_input_files(f"{FILES}/DR-001 도면 rev2.step")
    expect(a.get_by_text("DR-001 도면 rev2.step").first).to_be_visible(timeout=15000)
    expect(a.get_by_role("button", name="이전 리비전 1개")).to_be_visible()
    with a.expect_download() as dl:
        a.locator("li, tr").filter(has_text="금형사진.png").first.get_by_role("button", name="내려받기").click()
    assert dl.value.suggested_filename == "금형사진.png", dl.value.suggested_filename
    assert open(dl.value.path(), "rb").read()[:4] == b"\x89PNG"
    a.reload()
    expect(a.get_by_text("DR-001 도면 rev2.step").first).to_be_visible()
    shot(a, "m1_09_docs")

    # 10) 복제해서 새 금형
    a.goto(mold_url)
    a.get_by_role("button", name="복제해서 새 금형").click()
    a.get_by_role("button", name="복제하기").click()
    a.wait_for_url("**cloned=1**")
    expect(a.get_by_text("복제해 새 금형을 만들었습니다")).to_be_visible()
    expect(a.locator("#m-size:visible")).to_have_value("2400 x 1600 x 900")
    expect(a.locator("#m-contract:visible")).to_have_value("0")
    clone_url = a.url.split("?")[0]
    a.goto(clone_url + "?tab=parts")
    expect(a.get_by_label("부품명 30")).to_have_value("펀치 30")
    shot(a, "m1_10_clone")

    # 11) 금형 추가 (수주 선택) + 취소 처리
    a.goto(f"{BASE}/molds/new")
    a.locator("#order_id").select_option(index=1)
    a.fill("#op_no", "OP90")
    a.fill("#name", "추가 금형")
    a.get_by_role("button", name="저장", exact=True).click()
    a.wait_for_url(re.compile(r".*/molds/[0-9a-f-]+$"))
    expect(a.get_by_role("heading", name=re.compile("추가 금형"))).to_be_visible()
    a.get_by_role("button", name="취소 처리").click()
    expect(a.get_by_text("이 금형은 취소되었습니다")).to_be_visible()
    a.goto(f"{BASE}/molds")
    expect(a.get_by_text("추가 금형")).to_have_count(0)
    a.goto(f"{BASE}/molds?cancelled=1")
    expect(a.get_by_text("추가 금형")).to_be_visible()

    # 12) 공정 템플릿 (S33)
    a.goto(f"{BASE}/settings/templates")
    first_proc = a.get_by_label("공정", exact=True).first.input_value()
    a.get_by_label("표준시간(h)").first.fill("6")
    a.get_by_role("button", name="아래로").first.click()
    a.get_by_role("button", name="저장", exact=True).click()
    expect(a.get_by_text("템플릿을 저장했습니다")).to_be_visible()
    a.reload()
    assert a.get_by_label("공정", exact=True).nth(1).input_value() == first_proc
    expect(a.get_by_label("표준시간(h)").nth(1)).to_have_value("6")
    shot(a, "m1_11_templates")
    a.get_by_role("button", name="복제", exact=True).click()
    a.wait_for_url("**/settings/templates?t=**")
    expect(a.get_by_role("link", name=re.compile(r"\(복사\)"))).to_be_visible()

    # 13) 사무 직원(manager)도 수주·금형을 고칠 수 있고, 금액이 보인다
    B = browser.new_context(viewport={"width": 1366, "height": 860}, locale="ko-KR")
    b = B.new_page()
    login(b, "manager@daesung.test", "test1234b")
    b.goto(mold_url)
    expect(b.locator("#m-contract")).to_be_visible()
    expect(b.get_by_role("button", name="취소 처리")).to_have_count(0)  # 취소는 관리자만

    # 14) 휴대폰 화면
    M = browser.new_context(**p.devices["iPhone 13"], locale="ko-KR")
    m = M.new_page()
    login(m, "admin@daesung.test", "newpass123")
    m.goto(mold_url)
    shot(m, "m1_12_mobile_mold")
    m.goto(f"{BASE}/orders")
    shot(m, "m1_13_mobile_orders")

    assert not errors, errors
    browser.close()
print("E2E M1 OK")
