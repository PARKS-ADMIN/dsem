"""M2 끝-끝 테스트. 먼저 up.sh → e2e_m0.py → e2e_m1.py 순서로 돌린다."""
import os, re
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)
KST = timezone(timedelta(hours=9))
today = datetime.now(KST).date()


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)
    print("shot", name, page.url)


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(f"{BASE}/")


with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    A = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ko-KR")
    a = A.new_page()
    a.on("dialog", lambda d: d.accept())
    errors = []
    a.on("pageerror", lambda e: errors.append(str(e)))
    login(a, "admin@daesung.test", "newpass123")

    # 1) 금형 DS-...-001 의 공정·일정 탭: 공정이 없으면 템플릿 패널이 열려 있다
    a.goto(f"{BASE}/molds")
    a.get_by_role("link", name=re.compile(r"DS-\d{4}-001")).click()
    a.wait_for_url(re.compile(r".*/molds/[0-9a-f-]+$"))
    mold_url = a.url
    a.get_by_role("tab", name=re.compile("공정·일정")).click()
    a.wait_for_url("**tab=process**")
    expect(a.get_by_text("아직 공정이 없습니다")).to_be_visible()
    a.get_by_role("button", name="미리보기").click()
    preview = a.get_by_test_id("plan-preview")
    expect(preview).to_be_visible()
    expect(a.get_by_text("납기 역산으로 배치했습니다")).to_be_visible()
    n = preview.locator("tbody tr").count()
    assert n >= 5, n
    shot(a, "m2_01_template_preview")
    a.get_by_role("button", name="적용").click()
    expect(a.get_by_text(re.compile(r"공정을 저장했습니다 \(\d+개\)"))).to_be_visible()
    expect(a.get_by_label(f"공정 {n}", exact=True)).to_be_visible()
    # 날짜는 납기(27-04-15)보다 앞, 순서대로
    ends = [a.get_by_label(f"계획 종료 {i}", exact=True).input_value() for i in range(1, n + 1)]
    assert ends == sorted(ends) and ends[-1] < "2027-04-15", ends
    shot(a, "m2_02_tasks")

    # 2) 첫 공정 완료 처리 → 진척률이 오른다, 신호등이 생긴다
    a.get_by_label("상태 1", exact=True).select_option("done")
    a.get_by_role("button", name="저장", exact=True).click()
    expect(a.get_by_text(re.compile(r"공정을 저장했습니다"))).to_be_visible()
    a.reload()
    expect(a.get_by_label("상태 1", exact=True)).to_have_value("done")
    pct = a.locator("text=/^\\d+(\\.\\d)?%$/").first.inner_text()
    assert float(pct.rstrip("%")) > 0, pct

    # 3) 시간 바꾸고 [일정 다시 계산] → 저장
    a.get_by_label("계획(h) 2", exact=True).fill("40")
    a.get_by_role("button", name="일정 다시 계산").click()
    expect(a.get_by_text("다시 계산했습니다")).to_be_visible()
    a.get_by_role("button", name="저장", exact=True).click()
    expect(a.get_by_text(re.compile(r"공정을 저장했습니다"))).to_be_visible()
    a.reload()
    s2, e2 = a.get_by_label("계획 시작 2", exact=True).input_value(), a.get_by_label("계획 종료 2", exact=True).input_value()
    assert e2 > s2, (s2, e2)  # 40시간 = 5근무일
    shot(a, "m2_03_rescheduled")

    # 4) 개요 탭에 공정 진행 요약
    a.goto(mold_url)
    expect(a.get_by_text("공정 진행")).to_be_visible()

    # 5) 납기가 가까운 금형: 역산 시작일이 지나 오늘부터 배치 + 경고
    a.goto(f"{BASE}/molds/new")
    a.locator("#order_id").select_option(index=1)
    a.fill("#op_no", "OP70")
    a.fill("#name", "급한 금형")
    a.fill("#due_date", (today + timedelta(days=5)).isoformat())
    a.get_by_role("button", name="저장", exact=True).click()
    a.wait_for_url(re.compile(r".*/molds/[0-9a-f-]+$"))
    urgent = a.url
    a.goto(urgent + "?tab=process")
    a.get_by_role("button", name="미리보기").click()
    expect(a.get_by_text("역산 시작일이 이미 지났습니다")).to_be_visible()
    a.get_by_role("button", name="적용").click()
    expect(a.get_by_text(re.compile(r"공정을 저장했습니다"))).to_be_visible()
    a.goto(f"{BASE}/molds?q=OP70")
    expect(a.locator("tbody tr")).to_have_count(1)
    expect(a.locator("tbody tr [aria-label='지연']")).to_have_count(1)
    shot(a, "m2_04_urgent_red")

    # 6) 복제하면 공정도 복사된다 (날짜 없이)
    a.goto(mold_url)
    a.get_by_role("button", name="복제해서 새 금형").click()
    a.get_by_role("button", name="복제하기").click()
    a.wait_for_url("**cloned=1**")
    clone = a.url.split("?")[0]
    a.goto(clone + "?tab=process")
    expect(a.get_by_label(f"공정 {n}", exact=True)).to_be_visible()
    assert a.get_by_label("계획 시작 1", exact=True).input_value() == ""
    expect(a.get_by_label("상태 1", exact=True)).to_have_value("waiting")

    # 7) 경영자·사무 아닌 사람(사무 manager)도 공정 편집 가능
    B = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ko-KR")
    b = B.new_page()
    login(b, "manager@daesung.test", "test1234b")
    b.goto(mold_url + "?tab=process")
    expect(b.get_by_role("button", name="일정 다시 계산")).to_be_visible()

    assert not errors, errors
    browser.close()
print("E2E M2 OK")
