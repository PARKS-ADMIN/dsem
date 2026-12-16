"""M3 2부 모니터링(S80)·설비 연동 API 키·수신 API 끝-끝 테스트. e2e_m3.py 다음에 돌린다.
모니터링 화면 → 폰으로 작업 시작하면 5초 안에 '지금 작업 중'·진행 칸 반영 →
관리자 API 키 만들기 → 수신 API(401·400·422·202·429) → 설비 현황 '자동수집 가동' → 키 폐기 → 401
"""
import json, os, re, subprocess, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
API = f"{BASE}/api/v1/equipment/events"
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


def post(body, key=None, raw=None):
    data = raw if raw is not None else json.dumps(body).encode()
    req = urllib.request.Request(API, data=data, method="POST", headers={"content-type": "application/json"})
    if key is not None:
        req.add_header("x-api-key", key)
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b"{}"), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}"), dict(e.headers)


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


sql("update work_logs set ended_at = now(), result = 'partial' where ended_at is null")
sql("update downtime_events set ended_at = now() where ended_at is null")
sql("delete from api_keys")
sql("update equipment set status = 'idle', status_source = null, status_changed_at = null")
mold_no = sql("select mold_no from molds where mold_no like 'DS-%-001' limit 1")
mct_name = sql("select name from equipment where code = 'MCT-01'")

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

    # ── 1) S80 모니터링: 메뉴에서 열림
    a.get_by_role("link", name="모니터링", exact=True).click()
    a.wait_for_url(f"{BASE}/monitor")
    row = a.locator(f"[data-testid=monitor-row][data-mold='{mold_no}']")
    expect(row).to_be_visible()
    expect(a.get_by_test_id("kpi-working")).to_have_text("0명")
    expect(a.get_by_text("지금 작업 중인 사람이 없습니다.")).to_be_visible()
    expect(a.locator("[data-testid=equipment-strip] [data-code='MCT-01']")).to_be_visible()
    expect(a.get_by_text("자동 갱신 중")).to_be_visible()
    assert int(a.get_by_test_id("kpi-in-progress").inner_text().rstrip("개")) >= 1
    assert "원" not in a.locator("main:visible").inner_text(), "모니터링에 금액이 보이면 안 됨"

    # ── 2) 폰으로 작업 시작 → 5초 안에 반영
    m = ctx(390, 844)
    login(m, "manager@daesung.test", "test1234b")
    m.goto(f"{BASE}/shop")
    m.get_by_role("button", name="다른 작업 찾기").click()
    m.get_by_label("금형번호 숫자").fill(mold_no.split("-")[-1])
    m.get_by_role("button", name="검색").click()
    m.get_by_role("button", name=re.compile(re.escape(mold_no))).first.click()
    task_card = m.get_by_test_id("task-card").filter(has_text=re.compile(rf"{re.escape(mold_no)} · ")).first
    expect(task_card).to_be_visible()
    task_card.get_by_role("button", name="시작").click()
    dlg = m.get_by_role("dialog")
    dlg.get_by_role("button", name=re.compile("설비 (변경|선택)")).click()
    dlg.get_by_role("button", name=mct_name).click()
    dlg.get_by_role("button", name="예").click()
    expect(m.get_by_test_id("open-card")).to_contain_text(mold_no)
    t0 = time.time()
    item = a.get_by_test_id("working-item").filter(has_text="박영희")
    expect(item).to_contain_text(mold_no, timeout=5000)
    print(f"모니터링 반영 {time.time() - t0:.1f}초")
    expect(item).to_contain_text(mct_name)
    expect(a.get_by_test_id("kpi-working")).to_have_text("1명")
    expect(row.locator("[data-cell=active]").first).to_be_visible()
    expect(a.locator("[data-testid=equipment-strip] [data-code='MCT-01'] [data-state]")).to_have_attribute("data-state", "running")
    shot(a, "m3b_01_monitor")

    # 행 누르면 금형 화면
    row.click()
    a.wait_for_url(re.compile(rf"{BASE}/molds/"))

    # ── 3) 담당자(manager)는 API 키 화면에 못 들어감
    m.goto(f"{BASE}/settings/api-keys")
    expect(m.get_by_role("heading", name="설비 연동 API 키")).to_have_count(0)

    # ── 4) 관리자 API 키 만들기
    a.goto(f"{BASE}/settings")
    a.get_by_role("link", name=re.compile("설비 연동 API 키")).click()
    a.wait_for_url(f"{BASE}/settings/api-keys")
    a.get_by_label("키 이름").fill("1공장 수집기")
    a.get_by_role("button", name="키 만들기").click()
    key = a.get_by_test_id("new-api-key").inner_text().strip()
    assert key.startswith("dsem_") and len(key) > 40, key
    lst = a.get_by_test_id("api-key-list")
    expect(lst).to_contain_text("1공장 수집기")
    expect(lst).to_contain_text(key[:10])
    assert sql(f"select count(*) from api_keys where key_hash = encode(sha256('{key}'::bytea), 'hex')") == "1", "키는 해시로만 저장"
    assert key not in sql("select string_agg(key_prefix || key_hash, ',') from api_keys")
    shot(a, "m3b_02_api_keys")

    # ── 5) 수신 API
    st, body, _ = post({"equipment_code": "TOP-01", "event": "RUN"})
    assert st == 401, (st, body)
    st, body, _ = post({"equipment_code": "TOP-01", "event": "RUN"}, key="dsem_wrong")
    assert st == 401, (st, body)
    st, body, _ = post(None, key=key, raw=b"{not json")
    assert st == 400, (st, body)
    st, body, _ = post({"equipment_code": "TOP-01", "event": "DANCE"}, key=key)
    assert st in (400, 422), (st, body)
    st, body, _ = post({"equipment_code": "NOPE-99", "event": "RUN"}, key=key)
    assert st == 422 and "NOPE-99" in json.dumps(body), (st, body)
    st, body, _ = post([{"equipment_code": "TOP-01", "event": "COUNT", "value": "12"}, {"equipment_code": "TOP-01", "event": "RUN", "program": "O1234"}], key=key)
    assert st == 202 and body.get("accepted") == 2, (st, body)
    assert sql("select count(*) from equipment_events e join equipment q on q.id = e.equipment_id where q.code = 'TOP-01'") == "2"

    a.goto(f"{BASE}/equipment")
    t0 = time.time()
    top = a.locator("[data-testid=equipment-card][data-code='TOP-01']")
    expect(top.locator("[data-state]")).to_have_attribute("data-state", "running", timeout=5000)
    expect(top).to_contain_text("자동수집")
    print(f"설비 현황 API 반영 {time.time() - t0:.1f}초")
    shot(a, "m3b_03_equipment_api")

    # 정지 신호 → 정지
    st, _, _ = post({"equipment_code": "TOP-01", "event": "STOP"}, key=key)
    assert st == 202
    expect(top.locator("[data-state]")).to_have_attribute("data-state", "stopped", timeout=5000)
    # 예전 시각의 신호는 현재 상태를 덮어쓰지 않음
    old = time.strftime("%Y-%m-%dT%H:%M:%S+09:00", time.localtime(time.time() - 3600))
    st, _, _ = post({"equipment_code": "TOP-01", "event": "RUN", "occurred_at": old}, key=key)
    assert st == 202
    assert sql("select status from equipment where code = 'TOP-01'") == "stopped"

    # 분당 600회 초과 → 429
    kid = sql("select id from api_keys limit 1")
    sql(f"insert into api_key_usage (key_id, minute, hits) values ('{kid}', date_trunc('minute', now()), 600) "
        "on conflict (key_id, minute) do update set hits = 600")
    st, _, hdr = post({"equipment_code": "TOP-01", "event": "RUN"}, key=key)
    assert st == 429, st
    assert {k.lower(): v for k, v in hdr.items()}.get("retry-after") == "60"
    sql("delete from api_key_usage")

    # 마지막 사용 시각이 보임
    a.goto(f"{BASE}/settings/api-keys")
    expect(lst).not_to_contain_text("마지막 사용 없음")

    # ── 6) 폐기 → 401
    lst.get_by_role("button", name="폐기").click()
    expect(lst).to_contain_text("폐기됨")
    st, _, _ = post({"equipment_code": "TOP-01", "event": "RUN"}, key=key)
    assert st == 401, st

    # 정리: 폰 작업 닫기
    sql("update work_logs set ended_at = now(), result = 'partial' where ended_at is null")
    assert not errors, errors
    browser.close()
print("OK e2e_m3b")
