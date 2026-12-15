"""M0 끝-끝 테스트 (PRD 11장 F0 완료 기준). 실행 전: bash scripts/local-stack/up.sh, 데이터 초기화: bash scripts/local-stack/reset.sh"""
import email, glob, os, re, sys, time
from email import policy
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)
MAIL = f"{STACK}/mail"


def latest_link(to_addr, after_count, kind="verify"):
    for _ in range(40):
        files = sorted(glob.glob(f"{MAIL}/*.eml"))
        for f in reversed(files):
            n = int(os.path.basename(f)[:3])
            if n <= after_count:
                continue
            if to_addr not in open(f.replace(".eml", ".to")).read():
                continue
            msg = email.message_from_bytes(open(f, "rb").read(), policy=policy.default)
            body = ""
            for part in msg.walk():
                if part.get_content_type() in ("text/html", "text/plain"):
                    body += part.get_content()
            m = re.search(r'href="([^"]*/auth/v1/verify[^"]*)"', body) or re.search(r'(http\S*/auth/v1/verify\S*)', body)
            if m:
                return m.group(1).replace("&amp;", "&")
        time.sleep(0.5)
    raise RuntimeError(f"no mail for {to_addr}")


def mail_count():
    return len(glob.glob(f"{MAIL}/*.eml"))


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)
    print("shot", name, page.url)


with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    A = browser.new_context(viewport={"width": 1366, "height": 860}, locale="ko-KR")
    a = A.new_page()

    # 1) 관리자 가입
    a.goto(f"{BASE}/signup")
    shot(a, "01_signup")
    a.fill("#name", "박대표")
    a.fill("#email", "admin@daesung.test")
    a.fill("#password", "test1234a")
    a.fill("#password2", "test1234a")
    a.check("input[name=agree]")
    before = mail_count()
    a.click("button[type=submit]")
    a.wait_for_url("**/signup/verify**")
    shot(a, "02_verify")

    # 2) 인증 메일 링크
    link = latest_link("admin@daesung.test", before)
    a.goto(link)
    a.wait_for_url("**/start")
    shot(a, "03_start")

    # 3) 새 회사 만들기
    a.click("text=새 회사 만들기 >> nth=-1")
    a.wait_for_url("**/onboarding")
    a.fill("#company-name", "(주)대성엔지니어링")
    a.click("button[type=submit]")
    a.wait_for_url("**/onboarding?step=1")
    a.fill("#biz_no", "123-45-67890")
    a.fill("#default_rate", "55000")
    a.click("button:has-text('저장')")
    expect(a.get_by_text("저장했습니다")).to_be_visible()
    shot(a, "04_onboarding_company")

    # 4) 설비
    a.click("a:has-text('다음')")
    a.wait_for_url("**step=2")
    a.click("text=예시 3줄로 시작하기")
    a.get_by_label("시간당 임률(원)").first.fill("60000")
    a.click("button:has-text('저장')")
    expect(a.get_by_text("저장했습니다")).to_be_visible()
    expect(a.get_by_text("MCT-01")).to_be_visible()
    expect(a.get_by_label("종류").nth(2)).to_have_value("press_tryout")
    expect(a.get_by_label("시간당 임률(원)").nth(1)).to_have_value("")
    shot(a, "05_onboarding_equipment")

    # 5) 템플릿
    a.click("a:has-text('다음')")
    a.wait_for_url("**step=3")
    a.get_by_label("공법검토 표준시간(시간)").fill("4")
    a.click("button:has-text('저장')")
    expect(a.get_by_text("저장했습니다")).to_be_visible()
    shot(a, "06_onboarding_templates")

    # 6) 초대·작업자
    a.click("a:has-text('다음')")
    a.wait_for_url("**step=4")
    a.select_option("#invite-role", "manager")
    a.click("button:has-text('초대코드 만들기')")
    code_el = a.locator("span.font-mono.text-3xl")
    expect(code_el).to_be_visible()
    code = code_el.inner_text().strip()
    print("invite code", code)
    a.fill("#w-name", "김철수")
    a.fill("#w-pin", "1234")
    a.click("button:has-text('작업자 추가')")
    expect(a.get_by_text("PIN 있음")).to_be_visible()
    shot(a, "07_onboarding_invite")

    a.click("button:has-text('설정 완료하고 시작하기')")
    a.wait_for_url(f"{BASE}/")
    shot(a, "08_home_admin")

    # 7) 두 번째 사용자: 초대코드 링크로 가입
    B = browser.new_context(viewport={"width": 1366, "height": 860}, locale="ko-KR")
    b = B.new_page()
    b.goto(f"{BASE}/signup?code={code}")
    expect(b.locator("#code")).to_have_value(code)
    b.fill("#name", "이반장")
    b.fill("#email", "manager@daesung.test")
    b.fill("#password", "test1234b")
    b.fill("#password2", "test1234b")
    b.check("input[name=agree]")
    before = mail_count()
    b.click("button[type=submit]")
    b.wait_for_url("**/signup/verify**")
    b.goto(latest_link("manager@daesung.test", before))
    b.wait_for_url("**/start")
    shot(b, "09_start_join")
    b.click("button:has-text('합류 요청')")
    b.wait_for_url("**/pending")
    shot(b, "10_pending")

    # 8) 관리자 승인
    a.goto(f"{BASE}/settings/users")
    expect(a.get_by_text("이반장")).to_be_visible()
    shot(a, "11_users_pending")
    a.click("button:has-text('승인')")
    expect(a.get_by_text("승인을 기다리는 사람이 없습니다")).to_be_visible()
    shot(a, "12_users_after")

    # 9) 대기 화면이 자동으로 홈으로 (10초 간격 확인)
    b.wait_for_url(f"{BASE}/", timeout=25000)
    shot(b, "13_home_manager")
    # 사무 역할은 설정 > 사용자 메뉴가 없다
    b.goto(f"{BASE}/settings/users")
    b.wait_for_url("**/?denied=1")
    shot(b, "14_manager_denied")

    # 10) 알림
    a.goto(f"{BASE}/notifications")
    expect(a.get_by_text("이반장님이 가입 승인을 기다립니다")).to_be_visible()
    shot(a, "15_notifications")

    # 11) 모바일 화면
    M = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", storage_state=A.storage_state())
    m = M.new_page()
    m.goto(f"{BASE}/")
    shot(m, "16_mobile_home")
    m.click("button[aria-label='메뉴 열기']")
    shot(m, "17_mobile_menu")

    # 12) 로그아웃 → 틀린 비밀번호
    a.goto(f"{BASE}/")
    a.click("button:has-text('로그아웃')")
    a.wait_for_url("**/login")
    a.fill("#email", "admin@daesung.test")
    a.fill("#password", "wrongpass1")
    a.click("button[type=submit]")
    expect(a.get_by_text("이메일 또는 비밀번호가 맞지 않습니다.")).to_be_visible()
    shot(a, "18_login_error")

    # 13) 비밀번호 재설정
    a.goto(f"{BASE}/reset-password")
    a.fill("#email", "admin@daesung.test")
    before = mail_count()
    a.click("button[type=submit]")
    expect(a.get_by_text("재설정 메일을 보냈습니다")).to_be_visible()
    a.goto(latest_link("admin@daesung.test", before))
    a.wait_for_url("**/reset-password/new")
    a.fill("#password", "newpass123")
    a.fill("#password2", "newpass123")
    a.click("button[type=submit]")
    a.wait_for_url(f"{BASE}/")
    a.click("button:has-text('로그아웃')")
    a.wait_for_url("**/login")
    a.fill("#email", "admin@daesung.test")
    a.fill("#password", "newpass123")
    a.click("button[type=submit]")
    a.wait_for_url(f"{BASE}/")
    shot(a, "19_login_new_password")

    # 14) 설정 화면들
    for path, name in [("/settings", "20_settings"), ("/settings/equipment", "21_settings_equipment"), ("/settings/workers", "22_settings_workers")]:
        a.goto(f"{BASE}{path}")
        shot(a, name)

    browser.close()
    print("E2E OK")
