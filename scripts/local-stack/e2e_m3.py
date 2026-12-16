"""M3 1부 설비 현황(S50)·설비 상세(S51) 끝-끝 테스트. e2e_m2_office.py 다음에 돌린다.
개인 폰으로 작업 시작 → PC 설비 현황이 새로고침 없이 5초 안에 '가동' → 금형 상태 자동 변경 →
설비 상세(타임라인·가동률·작업일보) → PC 비가동 등록·끝 → 정보 수정 → 일시정지하면 '대기'
"""
import os, re, subprocess, time
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)
    print("shot", name, page.url)


def sql(q):
    out = subprocess.run(["psql", "-h", f"{STACK}/pg", "-p", "54329", "-U", "postgres", "-d", "mes_local", "-tAc", q],
                         capture_output=True, text=True, check=True)
    return out.stdout.strip()


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


# 앞 테스트가 남긴 진행 중 기록을 닫고 시작
sql("update work_logs set ended_at = now(), result = 'partial' where ended_at is null")
sql("update downtime_events set ended_at = now() where ended_at is null")
mold_no = sql("select mold_no from molds where mold_no like 'DS-%-001' limit 1")
mct = sql("select id from equipment where code = 'MCT-01'")
mct_name = sql(f"select name from equipment where id = '{mct}'")

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    errors = []

    def ctx(w=1440, h=900):
        c = browser.new_context(viewport={"width": w, "height": h}, locale="ko-KR")
        pg = c.new_page()
        pg.on("dialog", lambda d: d.accept())
        pg.on("pageerror", lambda e: errors.append(str(e)))
        return pg

    a = ctx()
    login(a, "admin@daesung.test", "newpass123")

    # ── 1) S50 설비 현황: 메뉴에서 열림, 설비 카드
    a.get_by_role("link", name="설비", exact=True).click()
    a.wait_for_url(f"{BASE}/equipment")
    card = a.locator(f"[data-testid=equipment-card][data-code='MCT-01']")
    expect(card).to_be_visible()
    expect(card.locator("[data-state]")).not_to_have_attribute("data-state", "running")
    expect(a.get_by_text("자동 갱신 중")).to_be_visible()

    # ── 2) 개인 폰(박영희)으로 MCT 1호기에서 작업 시작
    m = ctx(390, 844)
    login(m, "manager@daesung.test", "test1234b")
    m.goto(f"{BASE}/shop")
    m.get_by_role("button", name="다른 작업 찾기").click()
    m.get_by_label("금형번호 숫자").fill(mold_no.split("-")[-1])
    m.get_by_role("button", name="검색").click()
    m.get_by_role("button", name=re.compile(re.escape(mold_no))).first.click()
    task_card = m.get_by_test_id("task-card").filter(has_text=re.compile(rf"{re.escape(mold_no)} · ")).first
    expect(task_card).to_be_visible()
    proc = re.search(rf"{re.escape(mold_no)} · ([^\n]+)", task_card.inner_text()).group(1).strip()
    task_card.get_by_role("button", name="시작").click()
    dlg = m.get_by_role("dialog")
    dlg.get_by_role("button", name=re.compile("설비 (변경|선택)")).click()
    dlg.get_by_role("button", name=mct_name).click()
    expect(dlg.get_by_role("heading", name=re.compile(rf"{re.escape(mct_name)}.*에서 시작할까요"))).to_be_visible()
    dlg.get_by_role("button", name="예").click()
    expect(m.get_by_test_id("open-card")).to_contain_text(mold_no)
    t0 = time.time()

    # ★ PC 화면은 새로고침 없이 5초 안에 '가동' + 금형·작업자
    expect(card.locator("[data-state]")).to_have_attribute("data-state", "running", timeout=7000)
    print(f"반영까지 {time.time() - t0:.1f}초")
    expect(card).to_contain_text(mold_no)
    expect(card).to_contain_text("박영희")
    expect(a.get_by_test_id("running-count")).to_contain_text("가동 1")
    shot(a, "m3_01_board_running")

    # 금형 상태가 공정 단계에 맞게 자동으로 바뀐다 (D-024)
    stage = sql(f"""select p.stage from work_logs l join mold_tasks t on t.id = l.mold_task_id
                    join processes p on p.id = t.process_id where l.ended_at is null and l.equipment_id = '{mct}'""")
    mold_status = sql(f"select status from molds where mold_no = '{mold_no}'")
    expected = {"design": "design", "machining": "machining", "heat_treat": "heat_treat", "assembly": "assembly",
                "tryout": "tryout", "rework": "rework"}.get(stage)
    if expected:
        assert mold_status == expected, (stage, mold_status)

    # ── 3) S51 설비 상세
    card.click()
    a.wait_for_url(re.compile(r".*/equipment/[0-9a-f-]+$"))
    expect(a.get_by_role("heading", name=mct_name)).to_be_visible()
    expect(a.locator("[data-state]").first).to_have_attribute("data-state", "running")
    expect(a.get_by_text(proc).first).to_be_visible()
    a.wait_for_timeout(1500)
    expect(a.get_by_test_id("timeline").locator("[data-kind=run]").first).to_be_attached()
    expect(a.get_by_role("cell", name=mold_no).first).to_be_visible()
    expect(a.get_by_test_id("rate-chart").locator("> div")).to_have_count(14)
    a.get_by_role("link", name="주", exact=True).click()
    expect(a.get_by_test_id("rate-chart").locator("> div")).to_have_count(8)
    a.get_by_role("link", name="월", exact=True).click()
    expect(a.get_by_test_id("rate-chart").locator("> div")).to_have_count(6)
    a.get_by_role("link", name="일", exact=True).click()
    expect(a.get_by_test_id("rate-chart").locator("> div")).to_have_count(14)
    expect(a.get_by_text("아직 받은 신호가 없습니다")).to_be_visible()

    # ── 4) PC 에서 비가동 직접 등록 → 정지 + 사유 → 끝
    a.get_by_label("사유").select_option(label="고장")
    a.get_by_label("메모").fill("스핀들 소음")
    from datetime import datetime, timedelta, timezone
    a.get_by_label("시작 시각").fill((datetime.now(timezone(timedelta(hours=9))) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M"))
    a.get_by_role("button", name="비가동 등록").click()
    expect(a.get_by_text(re.compile(r"비가동 중: 고장")).first).to_be_visible()
    expect(a.locator("[data-state]").first).to_have_attribute("data-state", "stopped")
    a.wait_for_timeout(1000)
    expect(a.get_by_test_id("ranking")).to_contain_text("고장")
    expect(a.get_by_test_id("timeline").locator("[data-kind=stop]").first).to_be_attached()
    shot(a, "m3_02_detail_stopped")
    assert sql(f"select count(*) from downtime_events where equipment_id = '{mct}' and ended_at is null and source = 'pc'") == "1"

    a.goto(f"{BASE}/equipment")
    expect(card.locator("[data-state]")).to_have_attribute("data-state", "stopped")
    expect(card).to_contain_text("고장")
    card.click()
    a.wait_for_url(re.compile(r".*/equipment/[0-9a-f-]+$"))
    a.get_by_role("button", name="비가동 끝").click()
    expect(a.get_by_text("비가동을 끝냈습니다")).to_be_visible()
    expect(a.locator("[data-state]").first).to_have_attribute("data-state", "running")

    # ── 5) 정보 수정 (제작사·모델·설치일)
    a.get_by_text("수정", exact=True).click()
    a.fill("#eq-maker", "DOOSAN")
    a.fill("#eq-model", "BM-1530M · 테이블 3,000×1,350")
    a.fill("#eq-installed", "2019-05-01")
    a.get_by_role("button", name="저장").click()
    expect(a.get_by_text("저장했습니다")).to_be_visible()
    expect(a.get_by_role("definition").filter(has_text="DOOSAN")).to_be_visible()
    assert sql(f"select maker || '|' || installed_on from equipment where id = '{mct}'") == "DOOSAN|2019-05-01"
    shot(a, "m3_03_detail")

    # ── 6) 폰에서 일시정지 → PC 현황 '대기' (5초 안)
    a.goto(f"{BASE}/equipment")
    expect(card.locator("[data-state]")).to_have_attribute("data-state", "running")
    m.get_by_test_id("open-card").get_by_role("button", name="일시정지").click()
    expect(m.get_by_test_id("open-card").get_by_text("일시정지 중")).to_be_visible()
    expect(card.locator("[data-state]")).to_have_attribute("data-state", "idle", timeout=7000)
    expect(card).to_contain_text("일시정지")
    m.get_by_test_id("open-card").get_by_role("button", name="다시 시작").click()
    expect(card.locator("[data-state]")).to_have_attribute("data-state", "running", timeout=7000)

    # 모바일 화면
    m.goto(f"{BASE}/equipment")
    expect(m.locator(f"[data-testid=equipment-card][data-code='MCT-01']")).to_be_visible()
    shot(m, "m3_04_board_phone")

    assert not errors, errors
    browser.close()
print("E2E M3 OK")
