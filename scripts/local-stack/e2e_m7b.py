"""M7 2부 PWA·새 버전 배너 끝-끝 테스트. e2e_m7.py 다음에 돌린다.
앱 설치 정보(manifest)·아이콘·서비스워커 → /open 시작 주소(현장 단말이면 /shop) → 오프라인 안내 화면
→ 인터넷 끊기면 상단 배너 → 서버 버전이 바뀌면 '새 버전' 배너 + 새로고침 → 현장 화면에도 같은 배너
"""
import json, os, re
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=False)
    print("shot", name, page.url)


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()

    # ── 1. 설치 정보·아이콘·서비스워커 (로그인 없이 열려야 함)
    r = ctx.request.get(f"{BASE}/manifest.webmanifest")
    assert r.ok, r.status
    m = r.json()
    assert m["start_url"] == "/open" and m["display"] == "standalone", m
    assert m["name"] and m["short_name"] == "DSEM", m
    for icon in m["icons"]:
        ir = ctx.request.get(BASE + icon["src"])
        assert ir.ok and ir.headers["content-type"].startswith("image/"), icon
    assert any(i.get("purpose") == "maskable" for i in m["icons"])
    sw = ctx.request.get(f"{BASE}/sw.js")
    assert sw.ok and "/offline" in sw.text(), sw.status
    for path in ("/apple-icon.png", "/icon.svg", "/favicon.ico"):
        assert ctx.request.get(BASE + path).ok, path
    v = ctx.request.get(f"{BASE}/api/version")
    assert v.ok and v.json().get("version"), v.status
    assert "no-store" in v.headers.get("cache-control", ""), v.headers
    print("OK manifest·아이콘·sw·버전")

    # ── 2. /open: 로그인 안 했으면 로그인, 현장 단말 쿠키가 있으면 /shop
    page.goto(f"{BASE}/open")
    page.wait_for_url(re.compile(r"/login"))
    ctx.add_cookies([{"name": "dsem_kiosk", "value": "x", "url": BASE}])
    r = ctx.request.get(f"{BASE}/open", max_redirects=0)
    assert r.status in (302, 307, 308) and r.headers["location"].endswith("/shop"), (r.status, r.headers)
    ctx.clear_cookies()
    print("OK /open")

    # ── 3. 오프라인 안내 화면 (로그인 없이)
    page.goto(f"{BASE}/offline")
    expect(page.get_by_text("인터넷 연결이 끊겼습니다").first).to_be_visible()
    shot(page, "m7b_offline_page")

    # ── 4. 로그인 후 끊김 배너
    login(page, "admin@daesung.test", "newpass123")
    page.wait_for_load_state("networkidle")
    expect(page.get_by_test_id("app-offline-banner")).to_have_count(0)
    expect(page.get_by_test_id("new-version-banner")).to_have_count(0)
    ctx.set_offline(True)
    expect(page.get_by_test_id("app-offline-banner")).to_be_visible()
    shot(page, "m7b_offline_banner")
    ctx.set_offline(False)
    expect(page.get_by_test_id("app-offline-banner")).to_have_count(0)
    print("OK 끊김 배너")

    # ── 5. 서버 버전이 바뀌면 새 버전 배너 → 새로고침 누르면 다시 읽음
    page.route("**/api/version*", lambda route: route.fulfill(
        status=200, content_type="application/json", body=json.dumps({"version": "next-release"})))
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    banner = page.get_by_test_id("new-version-banner")
    expect(banner).to_be_visible()
    expect(banner).to_contain_text("새 버전이 있습니다")
    shot(page, "m7b_new_version")
    page.unroute("**/api/version*")
    with page.expect_navigation():
        page.get_by_test_id("new-version-reload").click()
    page.wait_for_load_state("networkidle")
    expect(page.get_by_test_id("new-version-banner")).to_have_count(0)
    print("OK 새 버전 배너")

    # ── 6. 현장 화면(/shop)에도 같은 배너
    page.goto(f"{BASE}/shop")
    page.wait_for_load_state("networkidle")
    page.route("**/api/version*", lambda route: route.fulfill(
        status=200, content_type="application/json", body=json.dumps({"version": "next-release"})))
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.get_by_test_id("new-version-banner")).to_be_visible()
    shot(page, "m7b_shop_new_version")
    page.unroute("**/api/version*")
    print("OK 현장 화면 배너")

    browser.close()
print("OK m7b")
