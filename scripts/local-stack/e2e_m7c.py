"""M7 3부 완료 기준 보충 끝-끝 테스트 (PRD 11장 중 다른 테스트가 확인하지 않던 것). e2e_m7b.py 다음에 돌린다.
인증 안 한 계정 로그인 → '이메일 인증이 아직' + [다시 보내기]
→ 작업자 계정: 금액 메뉴가 안 보이고 주소를 쳐도 거부
→ 작업지시에서 배정 → 작업자 폰 '오늘 내 작업'에 바로 → [시작]→[예] 두 번으로 시작
→ 폰(390)·태블릿(세로·가로)에서 버튼 64px 이상, 옆으로 잘리지 않음 → 사진 5장까지 → 정상 완료
→ 진행 중 금형 100개에서도 금형 목록·모니터링 2초 안, 진척 보드는 납기 빠른 순
수주 금형별 금액 합이 다르면 노란 경고
"""
import base64, os, re, subprocess, time
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
MAIL = f"{STACK}/mail"
os.makedirs(SHOTS, exist_ok=True)
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==")


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=False)
    print("shot", name, page.url)


def sql(q):
    out = subprocess.run(["psql", "-h", f"{STACK}/pg", "-p", "54329", "-U", "postgres", "-d", "mes_local", "-qtAc", q],
                         capture_output=True, text=True, check=True)
    return out.stdout.strip()


def mail_count():
    return len(os.listdir(MAIL)) if os.path.isdir(MAIL) else 0


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


def check_layout(page, label):
    """버튼이 64px 이상이고, 화면이 옆으로 넘치지 않는다 (PRD 11장 F2 마지막 줄)"""
    over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert over <= 1, f"{label}: 옆으로 {over}px 넘침"
    # 위쪽 줄(회사 이름·사무 화면·로그아웃)과 안내 띠를 뺀 모든 버튼
    sel = "button, a[href]"
    sizes = page.evaluate("""sel => [...document.querySelectorAll(sel)]
        .filter(b => b.offsetParent && !b.closest('header, [role=status], [role=alert]'))
        .map(b => [b.innerText.trim().replace(/\\s+/g, ' '), Math.round(b.getBoundingClientRect().height)])""", sel)
    small = [x for x in sizes if x[1] < 64]
    assert sizes, f"{label}: 작업 버튼이 없음"
    assert not small, f"{label}: 64px 보다 작은 작업 버튼 {small}"
    n = len(sizes)
    print(f"OK {label}: 작업 버튼 {n}개 64px 이상, 넘침 없음")


cid = sql("select id from companies where name like '%대성%' limit 1")
manager_uid = sql("select id from auth.users where email='manager@daesung.test'")
NEW_EMAIL = "newbie@daesung.test"
sql(f"delete from auth.users where email = '{NEW_EMAIL}'")
sql("delete from molds where mold_no like 'PERF-%'")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)

    def ctx(w, h):
        return browser.new_context(viewport={"width": w, "height": h}).new_page()

    # ── 1) 인증 안 한 계정으로 로그인 → 안내 + 다시 보내기 (F0 둘째 줄)
    u = ctx(1280, 800)
    u.goto(f"{BASE}/signup")
    u.fill("#name", "신입사원")
    u.fill("#email", NEW_EMAIL)
    u.fill("#password", "test1234n")
    u.fill("#password2", "test1234n")
    u.check("input[name=agree]")
    u.click("button[type=submit]")
    u.wait_for_url("**/signup/verify**")
    u.goto(f"{BASE}/login")
    u.fill("#email", NEW_EMAIL)
    u.fill("#password", "test1234n")
    u.click("button[type=submit]")
    expect(u.get_by_text("이메일 인증이 아직 안 됐습니다").first).to_be_visible()
    # 가입 직후에는 60초 간격 안내 → 60초가 지난 것으로 하고 다시 누르면 메일이 간다
    u.get_by_role("button", name="인증메일 다시 보내기").click()
    expect(u.get_by_text("60초 간격")).to_be_visible()
    sql(f"update auth.users set confirmation_sent_at = now() - interval '2 minutes' where email = '{NEW_EMAIL}'")
    before = mail_count()
    u.get_by_role("button", name="인증메일 다시 보내기").click()
    expect(u.get_by_text("인증메일을 다시 보냈습니다")).to_be_visible()
    for _ in range(20):
        if mail_count() > before:
            break
        time.sleep(0.5)
    assert mail_count() > before, "다시 보낸 메일이 없음"
    shot(u, "m7c_01_not_verified")
    u.context.close()
    sql(f"delete from auth.users where email = '{NEW_EMAIL}'")
    print("OK 인증 안 한 계정")

    sql(f"update memberships set role='worker' where user_id='{manager_uid}' and company_id='{cid}'")
    try:
        # ── 2) 작업자 계정: 금액 메뉴 없음, 주소를 쳐도 거부 (F0)
        m = ctx(390, 844)
        login(m, "manager@daesung.test", "test1234b")
        m.goto(f"{BASE}/molds")
        for name in ("수주·매출", "원가", "경영자 리포트", "조달"):
            expect(m.get_by_role("link", name=name, exact=True)).to_have_count(0)
        for path in ("/orders", "/sales", "/costs", "/report", "/procurement", "/settings"):
            m.goto(BASE + path)
            m.wait_for_url(re.compile(r"denied=1"))
        expect(m.get_by_text("권한이 없습니다").first).to_be_visible()
        print("OK 작업자 금액 화면 거부")

        # ── 3) 작업지시에서 박영희에게 배정 → 폰 '오늘 내 작업'에 바로 (F1)
        a = ctx(1280, 800)
        login(a, "admin@daesung.test", "newpass123")
        # 수주 등록: 금형별 금액 합이 수주금액과 다르면 노란 경고 (F1 첫 줄)
        a.goto(f"{BASE}/orders/new")
        a.fill("#amount", "100000000")
        a.get_by_label("금형별 금액(원) 1").fill("60000000")
        expect(a.get_by_text("배분 합계가 수주금액과 다릅니다")).to_be_visible()
        a.get_by_label("금형별 금액(원) 1").fill("100000000")
        expect(a.get_by_text("배분 합계가 수주금액과 같습니다")).to_be_visible()
        print("OK 금액 합 경고")

        a.goto(f"{BASE}/dispatch")
        card = a.get_by_test_id("dispatch-card").filter(has=a.get_by_role("combobox")).first
        expect(card).to_be_visible()
        label = card.locator("div.font-bold").first.inner_text().strip()
        mold_no = re.search(r"[A-Z]+-\d{4}-\d{3}", card.inner_text()).group(0)
        card.get_by_role("combobox").select_option(label="박영희")
        col = a.get_by_test_id("worker-column").filter(has=a.get_by_role("heading", name="박영희"))
        expect(col.get_by_text(label)).to_be_visible()
        print("배정:", mold_no, label)

        m.goto(f"{BASE}/shop")
        mine = m.locator("section").filter(has=m.get_by_role("heading", name="오늘 내 작업"))
        task_card = mine.get_by_test_id("task-card").filter(has_text=mold_no).first
        expect(task_card).to_be_visible()
        shot(m, "m7c_02_phone_today")
        check_layout(m, "폰 390px")

        # ── 4) 개인 폰: [시작] → [예] 두 번 (F2 둘째 줄). 설비가 정해진 공정이면 바로 '예'
        taps = 0
        task_card.get_by_role("button", name="시작").click(); taps += 1
        dlg = m.get_by_role("dialog")
        if dlg.get_by_role("button", name="예").is_disabled():
            dlg.get_by_role("button", name=re.compile("설비 (변경|선택)")).click()
            dlg.get_by_role("button").filter(has_text=re.compile("호기|MCT|프레스|드릴")).first.click()
            print("이 공정은 설비가 정해져 있지 않아 설비를 고름(+2)")
        dlg.get_by_role("button", name="예").click(); taps += 1
        open_card = m.get_by_test_id("open-card")
        expect(open_card).to_contain_text(mold_no)
        print(f"OK 폰에서 {taps}번 눌러 시작")
        check_layout(m, "폰 390px 작업 중")

        # 태블릿 세로·가로 (10인치)
        for w, h, name in ((800, 1280, "태블릿 세로"), (1280, 800, "태블릿 가로")):
            m.set_viewport_size({"width": w, "height": h})
            m.reload()
            expect(m.get_by_test_id("open-card")).to_be_visible()
            check_layout(m, name)
        shot(m, "m7c_03_tablet_landscape")
        m.set_viewport_size({"width": 390, "height": 844})

        # ── 5) 사진은 5장까지 (F2) → 정상 완료
        m.get_by_test_id("open-card").get_by_role("link", name="작업 종료").click()
        m.wait_for_url("**/shop/finish/**")
        check_layout(m, "작업 종료 화면")
        m.get_by_role("button", name="정상 완료").click()
        files = [{"name": f"p{i}.png", "mimeType": "image/png", "buffer": PNG} for i in range(6)]
        m.get_by_test_id("photo-input").set_input_files(files)
        expect(m.get_by_test_id("photo-list").locator("li")).to_have_count(5)
        expect(m.get_by_text("5장까지").first).to_be_visible()
        expect(m.get_by_role("button", name="사진 찍기 (5/5)")).to_be_disabled()
        shot(m, "m7c_04_photos")
        m.get_by_role("button", name="저장", exact=True).click()
        m.wait_for_url(re.compile(rf"{BASE}/shop"))
        expect(m.get_by_test_id("open-card")).to_have_count(0)
        n = sql(f"select cardinality(photo_paths) from work_logs l join molds d on d.id = l.mold_id where d.mold_no = '{mold_no}' order by l.started_at desc limit 1")
        assert n == "5", n
        print("OK 사진 5장 + 정상 완료")
        m.context.close()
    finally:
        sql(f"update memberships set role='manager' where user_id='{manager_uid}' and company_id='{cid}'")

    # ── 6) 진행 중 금형 100개에서도 2초 안 (F8 마지막 줄)
    order = sql(f"select id from orders where company_id='{cid}' and status <> 'cancelled' order by created_at limit 1")
    sql(f"""insert into molds (company_id, order_id, mold_no, op_no, die_type, name, due_date, status)
            select '{cid}', '{order}', 'PERF-' || lpad(g::text, 3, '0'), 'OP10', 'draw', '속도 확인 ' || g,
                   (now() at time zone 'Asia/Seoul')::date + (g % 40), 'machining'
              from generate_series(1, 100) g""")
    n_open = int(sql(f"select count(*) from molds where company_id='{cid}' and status not in ('done','delivered','cancelled')"))
    assert n_open >= 100, n_open
    for path in ("/molds", "/monitor", "/"):
        a.goto(BASE + path)  # 첫 계산(신호등 등)은 빼고
        a.wait_for_load_state("networkidle")
        t0 = time.time()
        a.goto(BASE + path)
        a.wait_for_load_state("domcontentloaded")
        took = time.time() - t0
        print(f"{path} 진행 중 금형 {n_open}개: {took:.2f}초")
        assert took < 2.0, (path, took)
    # 진척 보드는 납기 빠른 순 (F8 첫 줄)
    a.goto(f"{BASE}/monitor")
    nos = a.get_by_test_id("monitor-row").evaluate_all("rows => rows.map(r => r.dataset.mold)")
    assert len(nos) >= 20, len(nos)
    quoted = ",".join(f"'{n}'" for n in nos)
    dues = dict(line.split("|") for line in sql(f"select mold_no, coalesce(due_date::text, '9999-12-31') from molds where company_id='{cid}' and mold_no in ({quoted})").splitlines())
    seq = [dues[n] for n in nos]
    assert seq == sorted(seq), seq[:10]
    print(f"OK 진척 보드 {len(nos)}줄 납기 빠른 순")
    shot(a, "m7c_05_many_molds")
    sql("delete from molds where mold_no like 'PERF-%'")
    print("OK 금형 100개 2초 안")

    browser.close()
print("OK m7c")
