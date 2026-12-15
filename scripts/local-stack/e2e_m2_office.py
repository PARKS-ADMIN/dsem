"""M2 3부 사무 화면 + 오프라인 끝-끝 테스트. e2e_m2_shop.py 다음에 돌린다.
공정계획(S32) → 작업지시(S34)·인쇄 → 작업일보 관리(S43)·인쇄(S44)·엑셀 → 금형 작업실적 탭 → 현장 오프라인 저장(F2-7)
"""
import json, os, re, subprocess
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


mold_no = sql("select mold_no from molds where mold_no like 'DS-%-001' limit 1")
mold_id = sql(f"select id from molds where mold_no = '{mold_no}'")
task = lambda seq: sql(f"select id from mold_tasks where mold_id = '{mold_id}' and seq = {seq}")

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    errors = []

    def ctx(w=1440, h=900):
        c = browser.new_context(viewport={"width": w, "height": h}, locale="ko-KR")
        pg = c.new_page()
        pg.on("dialog", lambda d: d.accept())
        pg.on("pageerror", lambda e: errors.append(str(e)))
        return c, pg

    _, a = ctx()
    login(a, "admin@daesung.test", "newpass123")

    # ── 1) S32 공정계획: 막대 눌러 날짜 바꾸기 → 뒤 공정 같이 미루기 → 저장
    a.goto(f"{BASE}/schedule?from=2027-03-22&range=2w&q={mold_no}")
    expect(a.get_by_role("tab", name="금형별 간트")).to_have_attribute("aria-selected", "true")
    t30 = task(30)
    bar = a.locator(f"[data-testid=plan-bar][data-task='{t30}']")
    expect(bar).to_be_visible()
    shot(a, "m2o_01_gantt")
    bar.click()
    dlg = a.get_by_role("dialog")
    dlg.get_by_label("종료").fill("2027-04-02")
    dlg.get_by_role("button", name="적용").click()
    expect(a.get_by_text(re.compile(r"뒤 공정 \d+개와 날짜가 겹칩니다"))).to_be_visible()
    a.get_by_role("button", name="같이 미루기").click()
    expect(a.get_by_text(re.compile("저장하지 않은 변경 \\d+건"))).to_be_visible()
    a.get_by_role("button", name=re.compile("변경사항 저장")).click()
    expect(a.get_by_text(re.compile(r"공정 \d+개의 일정을 저장했습니다"))).to_be_visible()
    assert sql(f"select planned_end from mold_tasks where id = '{t30}'") == "2027-04-02"
    assert sql(f"select planned_start > '2027-04-02' from mold_tasks where id = '{task(40)}'") == "t"

    # 끌어서 옮기기 → 되돌리기
    b40 = a.locator(f"[data-testid=plan-bar][data-task='{t30}']")
    box = b40.bounding_box()
    a.mouse.move(box["x"] + 5, box["y"] + box["height"] / 2)
    a.mouse.down()
    a.mouse.move(box["x"] + 5 + 120, box["y"] + box["height"] / 2, steps=8)
    a.mouse.up()
    if a.get_by_role("button", name="이것만").count():
        a.get_by_role("button", name="이것만").click()
    expect(a.get_by_text(re.compile("저장하지 않은 변경 1건"))).to_be_visible()
    a.get_by_role("button", name="되돌리기").click()
    expect(a.get_by_text(re.compile("저장하지 않은 변경"))).to_have_count(0)

    # 설비별 간트, 부하표 칸 → 그날 공정 목록 (이번 주: 급한 금형 공정이 있다)
    urgent_no = sql("select mold_no from molds where name = '급한 금형' limit 1")
    a.goto(f"{BASE}/schedule?view=equipment")
    expect(a.locator("[data-testid=plan-bar]").filter(has_text=urgent_no).first).to_be_visible()
    a.get_by_role("tab", name="설비 부하표").click()
    cell = a.get_by_role("button", name=re.compile(r" [1-9]\d*%$")).first
    cell.click()
    expect(a.get_by_test_id("load-detail")).to_contain_text(urgent_no)
    shot(a, "m2o_02_load")
    a.goto(f"{BASE}/schedule?from=2027-03-22&range=2w&q={mold_no}")

    # 선택 금형 다시 계산
    a.get_by_role("tab", name="금형별 간트").click()
    a.get_by_label(f"{mold_no} 선택").check()
    a.get_by_role("button", name=re.compile("선택 금형 일정 다시 계산")).click()
    expect(a.get_by_text(re.compile(r"공정 \d+개를 납기에서 다시 역산했습니다"))).to_be_visible()

    # 경고 패널: 급한 금형(OP70) 예상완료 > 납기 가 보인다
    a.goto(f"{BASE}/schedule")
    expect(a.get_by_role("button", name=re.compile(rf"{urgent_no} 예상완료"))).to_be_visible()
    shot(a, "m2o_03_schedule_now")

    # ── 2) S34 작업지시: 급한 금형 첫 공정을 김철수에게 (선택 상자) + 다른 공정은 끌어 놓기
    a.goto(f"{BASE}/dispatch")
    cards = a.get_by_test_id("dispatch-card").filter(has_text=urgent_no)
    expect(cards.first).to_be_visible()
    first_label = cards.first.locator("div.font-bold").first.inner_text()
    cards.first.get_by_role("combobox").select_option(label="김철수")
    col = a.get_by_test_id("worker-column").filter(has=a.get_by_role("heading", name="김철수"))
    expect(col.get_by_text(first_label)).to_be_visible()
    second = a.get_by_test_id("dispatch-card").filter(has_text=urgent_no).filter(has_not_text=first_label).first
    second_label = second.locator("div.font-bold").first.inner_text()
    second.drag_to(a.get_by_test_id("worker-column").filter(has=a.get_by_role("heading", name="박영희")))
    col2 = a.get_by_test_id("worker-column").filter(has=a.get_by_role("heading", name="박영희"))
    expect(col2.get_by_text(second_label)).to_be_visible()
    a.reload()
    expect(a.get_by_test_id("worker-column").filter(has=a.get_by_role("heading", name="박영희")).get_by_text(second_label)).to_be_visible()
    assert int(sql(f"select count(*) from mold_tasks where dispatch_date = '{today}' and assignee_worker_id is not null")) >= 2
    shot(a, "m2o_04_dispatch")
    a.goto(f"{BASE}/dispatch/print?date={today}")
    expect(a.get_by_test_id("print-page")).to_have_count(2)
    expect(a.get_by_test_id("print-page").first).to_contain_text("작업지시서")
    shot(a, "m2o_05_dispatch_print")

    # ── 3) S43 작업일보: 종료 누락(어제 시작) 배지, 대리 입력 2건(시간 겹침), 시각 수정, 승인, 엑셀, 인쇄
    yesterday = today - timedelta(days=1)
    sql(f"""insert into work_logs (company_id, mold_task_id, mold_id, worker_id, started_at, source)
            select m.company_id, '{task(60)}', m.id, w.id, '{yesterday} 09:00+09', 'shop'
            from molds m, workers w where m.id = '{mold_id}' and w.name = '김철수'""")
    a.goto(f"{BASE}/work-logs")
    rows = a.get_by_test_id("log-row")
    expect(rows.first).to_be_visible()
    expect(rows.filter(has_text="종료 누락")).to_have_count(1)

    def proxy(start, end):
        a.get_by_role("button", name="대리 입력").click()
        f = a.get_by_role("form", name="대리 입력")
        f.get_by_label("대리 입력 작업자").select_option(label="박영희")
        f.get_by_label("대리 입력 금형").select_option(mold_id)
        f.get_by_label("대리 입력 공정").select_option(index=1)
        f.get_by_label("시작 시각").fill(f"{today}T{start}")
        f.get_by_label("종료 시각").fill(f"{today}T{end}")
        f.get_by_label("결과").select_option("partial")
        f.get_by_role("button", name="저장").click()
        expect(a.get_by_text("작업일보를 추가했습니다")).to_be_visible()

    proxy("08:30", "12:30")
    proxy("10:00", "11:00")
    expect(rows.filter(has_text="박영희").filter(has_text="시간 겹침")).to_have_count(2)
    # 08:30~12:30 = 4시간 − 점심 30분 = 3.5h
    expect(rows.filter(has_text="박영희").filter(has_text="3.5")).to_have_count(1)
    shot(a, "m2o_06_worklogs")

    # 상세 패널: 시각 바꾸고 사유 없이 저장 → 거절, 사유 넣으면 '시각 수정됨'
    rows.filter(has_text="박영희").filter(has_text="3.5").click()
    panel = a.get_by_role("complementary", name="작업일보 상세")
    panel.get_by_label("종료 시각").fill(f"{today}T09:30")
    panel.get_by_role("button", name="저장").click()
    panel.get_by_label("수정 사유").fill("종료를 늦게 누름")
    panel.get_by_role("button", name="저장").click()
    expect(panel.get_by_text("저장했습니다")).to_be_visible()
    expect(rows.filter(has_text="박영희").filter(has_text="시각 수정됨")).to_have_count(1)
    expect(rows.filter(has_text="박영희").filter(has_text="시간 겹침")).to_have_count(0)
    expect(panel.get_by_text("수정 사유: 종료를 늦게 누름")).to_be_visible()

    # 사진이 있는 현장 기록(불량)의 상세 → 사진
    rows.filter(has_text="불량·재작업").first.click()
    expect(a.get_by_test_id("detail-photos").locator("img")).to_have_count(1)

    # 선택 승인 (진행 중은 빠짐)
    a.get_by_label("전체 선택").check()
    a.get_by_role("button", name=re.compile("선택 승인")).click()
    expect(a.get_by_text(re.compile(r"\d+건을 승인했습니다"))).to_be_visible()
    assert int(sql("select count(*) from work_logs where approved_at is not null")) >= 3
    expect(a.get_by_test_id("log-summary")).to_contain_text("총 작업시간")
    shot(a, "m2o_07_worklogs_approved")

    csv = a.request.get(f"{BASE}/work-logs/export?date={today}")
    assert csv.ok and "작업자" in csv.text() and "박영희" in csv.text(), csv.status
    a.goto(f"{BASE}/work-logs/print?date={today}")
    expect(a.get_by_test_id("print-page")).to_have_count(int(sql(
        f"select count(distinct worker_id) from work_logs where started_at >= '{today} 00:00+09' or ended_at is null")))
    shot(a, "m2o_08_worklog_print")

    # 금형 작업실적 탭
    a.goto(f"{BASE}/molds/{mold_id}?tab=work")
    expect(a.get_by_test_id("log-row").first).to_be_visible()

    # ── 4) 오프라인(F2-7): 단말을 다시 등록하고, 연결을 끊은 채 시작·일시정지·종료 → 다시 연결되면 자동 전송, 중복 없음
    kc, k = ctx(1024, 768)
    login(k, "admin@daesung.test", "newpass123")
    k.goto(f"{BASE}/settings/kiosk")
    k.fill("#kiosk-name", "2공장 태블릿")
    k.get_by_role("button", name="이 기기를 현장 단말로 등록").click()
    expect(k.get_by_text("단말로 등록되어 있습니다")).to_be_visible()
    k.get_by_role("button", name="로그아웃").click()
    k.wait_for_url("**/login**")
    k.goto(f"{BASE}/shop")
    k.get_by_role("button", name="김철수", exact=True).click()
    for d in "1234":
        k.get_by_role("dialog").get_by_role("button", name=d, exact=True).click()
    expect(k.get_by_test_id("open-card")).to_be_visible()  # 어제부터 열린 기록
    k.get_by_role("button", name="다른 작업 찾기").click()
    k.get_by_label("금형번호 숫자").fill(mold_no.split("-")[-1])
    k.get_by_role("button", name="검색").click()
    k.get_by_role("button", name=re.compile(re.escape(mold_no))).first.click()
    target = k.get_by_test_id("task-card").filter(has_text=re.compile(rf"{re.escape(mold_no)} · ")).first
    expect(target).to_be_visible()
    logs_before = int(sql("select count(*) from work_logs"))

    kc.set_offline(True)
    target.get_by_role("button", name="시작").click()
    k.get_by_role("dialog").get_by_role("button", name="예").click()
    expect(k.get_by_test_id("offline-banner")).to_contain_text("1건")
    expect(k.get_by_test_id("pending-card")).to_be_visible()
    expect(k.get_by_test_id("open-card")).to_have_count(0)
    k.get_by_test_id("pending-card").get_by_role("button", name="일시정지").click()
    expect(k.get_by_test_id("offline-banner")).to_contain_text("2건")
    k.get_by_test_id("pending-card").get_by_role("button", name="작업 종료").click()
    fin = k.get_by_role("dialog", name="작업 종료")
    fin.get_by_role("button", name="정상 완료").click()
    fin.get_by_role("button", name="저장").click()
    expect(k.get_by_test_id("offline-banner")).to_contain_text("3건")
    expect(k.get_by_test_id("pending-card")).to_have_count(0)
    shot(k, "m2o_09_offline")
    queue = k.evaluate("localStorage.getItem('dsem-shop-queue')")
    assert int(sql("select count(*) from work_logs")) == logs_before  # 아직 아무것도 안 감

    kc.set_offline(False)
    k.evaluate("window.dispatchEvent(new Event('online'))")
    expect(k.get_by_test_id("offline-banner")).to_have_count(0, timeout=20000)
    ev = json.loads(queue)[0]["payload"]["clientEventId"]
    row = sql(f"select result || '|' || (ended_at is not null) || '|' || (select count(*) from work_log_pauses p where p.work_log_id = l.id) from work_logs l where client_event_id = '{ev}'")
    assert row == "done|true|1", row
    assert sql(f"select result from work_logs where mold_task_id = '{task(60)}' and started_at::date = '{yesterday}'") == "partial"
    after = int(sql("select count(*) from work_logs"))
    assert after == logs_before + 1, (logs_before, after)

    # 같은 기록을 한 번 더 보내도(재전송) 중복이 생기지 않는다
    k.evaluate("q => { localStorage.setItem('dsem-shop-queue', q); window.dispatchEvent(new Event('online')); }", queue)
    expect(k.get_by_test_id("offline-banner")).to_have_count(0, timeout=20000)
    assert int(sql("select count(*) from work_logs")) == after
    assert sql(f"select count(*) from work_log_pauses p join work_logs l on l.id = p.work_log_id where l.client_event_id = '{ev}'") == "1"
    shot(k, "m2o_10_back_online")

    assert not errors, errors
    browser.close()
print("E2E M2 OFFICE OK")
