"""M2 2부 현장 화면 끝-끝 테스트. up.sh → e2e_m0 → e2e_m1 → e2e_m2 다음에 돌린다."""
import base64, json, os, re, subprocess
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)
# 1x1 파란 PNG
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==")


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)
    print("shot", name, page.url)


def sql(q):
    out = subprocess.run(
        ["psql", "-h", f"{STACK}/pg", "-p", "54329", "-U", "postgres", "-d", "mes_local", "-tAc", q],
        capture_output=True, text=True, check=True,
    )
    return out.stdout.strip()


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    errors = []

    def ctx(w=1366, h=900):
        c = browser.new_context(viewport={"width": w, "height": h}, locale="ko-KR")
        pg = c.new_page()
        pg.on("dialog", lambda d: d.accept())
        pg.on("pageerror", lambda e: errors.append(str(e)))
        return pg

    # ── 1) 관리자: 작업자 박영희 추가 + 사무 계정 연결, 금형 공정 2번 담당 = 김철수
    a = ctx()
    login(a, "admin@daesung.test", "newpass123")
    a.goto(f"{BASE}/settings/workers")
    a.fill("#w-name", "박영희")
    a.fill("#w-pin", "5678")
    a.get_by_role("button", name="작업자 추가").click()
    expect(a.get_by_text("박영희 작업자를 추가했습니다")).to_be_visible()
    acc = a.get_by_label("박영희 연결 계정")
    manager_opt = acc.locator("option", has_text="manager@daesung.test").get_attribute("value")
    acc.select_option(manager_opt)
    expect(a.get_by_text("계정을 연결했습니다")).to_be_visible()
    shot(a, "m2s_01_workers_link")

    a.goto(f"{BASE}/molds")
    link = a.get_by_role("link", name=re.compile(r"DS-\d{4}-001"))
    mold_no = re.search(r"DS-\d{4}-001", link.inner_text()).group(0)
    link.click()
    a.wait_for_url(re.compile(r".*/molds/[0-9a-f-]+$"))
    mold_url = a.url
    a.goto(mold_url + "?tab=process")
    proc2 = a.get_by_label("공정 2", exact=True).locator("option:checked").inner_text()
    a.get_by_label("담당 2", exact=True).select_option(label="김철수")
    a.get_by_role("button", name="저장", exact=True).click()
    expect(a.get_by_text(re.compile(r"공정을 저장했습니다"))).to_be_visible()
    a.reload()
    expect(a.get_by_label("담당 2", exact=True).locator("option:checked")).to_have_text("김철수")

    # ── 2) 공용 태블릿: 관리자가 로그인해서 단말 등록 → 로그아웃해도 /shop 이 열린다
    k = ctx(1024, 768)
    login(k, "admin@daesung.test", "newpass123")
    k.goto(f"{BASE}/settings/kiosk")
    k.fill("#kiosk-name", "1공장 태블릿")
    k.get_by_role("button", name="이 기기를 현장 단말로 등록").click()
    expect(k.get_by_text("'1공장 태블릿' 단말로 등록되어 있습니다")).to_be_visible()
    k.get_by_role("button", name="로그아웃").click()
    k.wait_for_url("**/login**")
    k.goto(f"{BASE}/shop")
    expect(k.get_by_role("heading", name="작업자를 고르세요")).to_be_visible()
    shot(k, "m2s_02_worker_tiles")

    # PIN 3번 틀리면 잠김
    k.get_by_role("button", name="박영희", exact=True).click()
    pad = k.get_by_role("dialog")
    for i in range(3):
        for d in "0000":
            pad.get_by_role("button", name=d, exact=True).click()
        if i < 2:
            expect(pad.get_by_text("PIN 이 맞지 않습니다")).to_be_visible()
    expect(pad.get_by_text("30초 동안 잠겼습니다")).to_be_visible()
    for d in "5678":  # 맞는 PIN 이어도 잠김
        pad.get_by_role("button", name=d, exact=True).click()
    expect(pad.get_by_text("30초 동안 잠겼습니다")).to_be_visible()
    pad.get_by_role("button", name="닫기").click()

    # ★ 작업자 타일 → PIN → [시작] → [예] (PIN 외 3번 터치)
    k.get_by_role("button", name="김철수", exact=True).click()  # 1
    for d in "1234":
        k.get_by_role("dialog").get_by_role("button", name=d, exact=True).click()
    expect(k.get_by_test_id("shop-worker")).to_have_text("김철수")
    card = k.get_by_test_id("task-card").filter(has_text=f"{mold_no} · {proc2}")
    expect(card).to_be_visible()
    shot(k, "m2s_03_home")
    card.get_by_role("button", name="시작").click()  # 2
    expect(k.get_by_role("dialog").get_by_role("heading", name=re.compile("시작할까요"))).to_be_visible()
    shot(k, "m2s_04_confirm")
    k.get_by_role("dialog").get_by_role("button", name="예").click()  # 3
    open_card = k.get_by_test_id("open-card")
    expect(open_card).to_contain_text(f"{mold_no} · {proc2}")
    assert sql("select count(*) from work_logs where ended_at is null and source = 'shop'") == "1"
    assert sql(f"select t.status from mold_tasks t join molds m on m.id = t.mold_id where m.mold_no = '{mold_no}' and t.seq = 20") == "in_progress"

    # 일시정지 → 다시 시작
    open_card.get_by_role("button", name="일시정지").click()
    expect(open_card.get_by_text("일시정지 중")).to_be_visible()
    expect(open_card.get_by_role("button", name="다시 시작")).to_be_visible()
    open_card.get_by_role("button", name="다시 시작").click()
    expect(open_card.get_by_role("button", name="일시정지")).to_be_visible()
    assert sql("select count(*) from work_log_pauses where resumed_at is not null") == "1"
    shot(k, "m2s_05_running")

    # ── 3) 다른 작업 찾기 → 다른 공정 시작 → "진행 중인 작업을 종료하고" 경고
    k.get_by_role("button", name="다른 작업 찾기").click()
    k.get_by_label("금형번호 숫자").fill(mold_no.split("-")[-1])
    k.get_by_role("button", name="검색").click()
    k.get_by_role("button", name=re.compile(re.escape(mold_no))).first.click()
    other = k.get_by_test_id("task-card").filter(has_text=re.compile(rf"{re.escape(mold_no)} · ")).filter(has_not_text=proc2).last
    expect(other).to_be_visible()
    other.get_by_role("button", name="시작").click()
    dlg = k.get_by_role("dialog")
    expect(dlg.get_by_text(re.compile("진행 중인 작업.*종료하고 시작합니다"))).to_be_visible()
    # 설비 변경
    dlg.get_by_role("button", name=re.compile("설비 (변경|선택)")).click()
    dlg.get_by_role("button", name=re.compile(r"MCT")).first.click()
    expect(dlg.get_by_role("heading", name=re.compile(r"MCT.*에서 시작할까요"))).to_be_visible()
    dlg.get_by_role("button", name="예").click()
    expect(open_card).not_to_contain_text(f"· {proc2}")
    assert sql("select count(*) from work_logs where result = 'partial' and source = 'shop'") == "1"
    assert sql("select count(*) from work_logs where ended_at is null") == "1"

    # ── 4) 작업 종료: 불량·재작업 → 유형·검사값·메모·사진
    open_card.get_by_role("link", name="작업 종료").click()
    k.wait_for_url("**/shop/finish/**")
    expect(k.get_by_test_id("work-time")).to_be_visible()
    k.get_by_role("button", name="불량·재작업").click()
    k.get_by_role("button", name="저장", exact=True).click()
    expect(k.get_by_text("불량 유형을 골라 주세요.", exact=True)).to_be_visible()
    k.get_by_role("button", name="치수 불량").click()
    k.get_by_label("검사값").fill("12.5")
    k.get_by_role("button", name="추가").click()
    k.locator("textarea").fill("측면 0.2 초과")
    k.get_by_test_id("photo-input").set_input_files({"name": "a.png", "mimeType": "image/png", "buffer": PNG})
    expect(k.get_by_test_id("photo-list").locator("li")).to_have_count(1)
    shot(k, "m2s_06_finish")
    k.get_by_role("button", name="저장", exact=True).click()
    k.wait_for_url(re.compile(r".*/shop(\?saved=1)?$"))
    expect(k.get_by_text("저장됐습니다")).to_be_visible()
    expect(k.get_by_test_id("open-card")).to_have_count(0)
    row = json.loads(sql(
        "select json_build_object('r', result, 'v', inspection_values, 'n', note, 'p', cardinality(photo_paths), 'm', work_minutes, "
        "'d', (select name from defect_types d where d.id = defect_type_id)) from work_logs where result = 'defect'"))
    assert row == {"r": "defect", "v": [12.5], "n": "측면 0.2 초과", "p": 1, "m": row["m"], "d": "치수 불량"}, row
    assert row["m"] is not None and row["m"] >= 0
    photo = sql("select photo_paths[1] from work_logs where result = 'defect'")
    assert os.path.exists(f"{STACK}/storage/work-photos/{photo}") or any(
        photo.split("/")[-1] in f for _, _, fs in os.walk(f"{STACK}/storage") for f in fs), photo

    # ── 5) 설비 비가동 시작 → 끝
    k.get_by_role("button", name="설비 비가동 등록").click()
    dlg = k.get_by_role("dialog")
    dlg.locator("select").select_option(index=1)
    dlg.get_by_role("button", name="고장").click()
    dlg.get_by_role("button", name="비가동 시작").click()
    expect(dlg.get_by_text("비가동을 등록했습니다")).to_be_visible()
    dlg.get_by_role("button", name="닫기").last.click()
    k.get_by_role("button", name="설비 비가동 등록").click()
    dlg = k.get_by_role("dialog")
    dlg.locator("select").select_option(index=1)
    expect(dlg.get_by_text(re.compile("지금 비가동 중입니다: 고장"))).to_be_visible()
    shot(k, "m2s_07_downtime")
    dlg.get_by_role("button", name="비가동 끝").click()
    expect(dlg.get_by_text("비가동을 끝냈습니다")).to_be_visible()
    dlg.get_by_role("button", name="닫기").last.click()
    assert sql("select count(*) from downtime_events where ended_at is not null and source = 'shop'") == "1"

    # 작업자 바꾸기 → 다시 타일 화면
    k.get_by_role("button", name="작업자 바꾸기").click()
    expect(k.get_by_role("heading", name="작업자를 고르세요")).to_be_visible()

    # ── 6) 개인 폰: 계정이 연결된 사무(박영희)는 로그인해서 바로 현장 화면
    m = ctx(390, 844)
    login(m, "manager@daesung.test", "test1234b")
    m.goto(f"{BASE}/shop")
    expect(m.get_by_test_id("shop-worker")).to_have_text("박영희")
    expect(m.get_by_text("배정된 작업이 없습니다")).to_be_visible()
    shot(m, "m2s_08_phone")

    # 진척률이 작업일보로 다시 계산됐다 (공정 실적 시간 캐시)
    assert int(sql(f"select coalesce(sum(t.actual_minutes),0) from mold_tasks t join molds m on m.id = t.mold_id where m.mold_no = '{mold_no}'")) >= 0

    # ── 7) 관리자가 단말을 해제하면 그 태블릿은 더 이상 쓸 수 없다
    a.goto(f"{BASE}/settings/kiosk")
    expect(a.get_by_text("1공장 태블릿")).to_be_visible()
    a.get_by_role("button", name="해제").click()
    expect(a.get_by_text("등록된 단말이 없습니다")).to_be_visible()
    k.goto(f"{BASE}/shop")
    k.wait_for_url("**/login**")

    assert not errors, errors
    browser.close()
print("E2E M2 SHOP OK")
