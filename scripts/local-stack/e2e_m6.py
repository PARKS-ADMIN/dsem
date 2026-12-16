"""M6 1부 AI 검색(S95) 끝-끝 테스트. e2e_m5b.py 다음에 돌린다.
진짜 Claude 대신 가짜 Claude 서버(127.0.0.1:8765)를 띄운다. 웹 서버는 아래 환경변수로 켜져 있어야 한다:
  ANTHROPIC_BASE_URL=http://127.0.0.1:8765 ANTHROPIC_API_KEY=test-key pnpm start
Ctrl+K → 예시 칩 '지연 금형' → 답·AI가 쓴 조건·표 → [화면에서 열기] 같은 건수 → 👍 저장
→ '1호기' 되묻기 → 칩 → 결과 → 원가율 90% → 작업자는 매출 '권한 없음'(금액 안 나옴)
→ AI 오류면 낱말 검색으로 대신 → 모든 질문이 ai_queries 에 → AI 에게 간 도구는 모두 조회용, 결과는 20줄까지만
"""
import json, os, re, subprocess, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)
REQUESTS = []


def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=False)
    print("shot", name, page.url)


def sql(q):
    out = subprocess.run(["psql", "-h", f"{STACK}/pg", "-p", "54329", "-U", "postgres", "-d", "mes_local", "-qtAc", q],
                         capture_output=True, text=True, check=True)
    return out.stdout.strip()


def login(page, email, pw):
    page.goto(f"{BASE}/login")
    page.fill("#email", email)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(rf"{BASE}/(shop)?$"))


def plan(question):
    """질문 → 가짜 Claude 가 고르는 도구"""
    picked = re.search(r"\(설비: ([^)]+)\)", question)
    if "고장" in question:
        return "error", None
    if "지연" in question:
        return "find_molds", {"late": True}
    if "호기" in question:
        return "find_work_logs", {"equipment": picked.group(1) if picked else "1호기", "period": "this_year"}
    if "원가율" in question:
        return "get_cost_summary", {"min_ratio": 0.9, "sort": "ratio_desc"}
    if "매출" in question:
        return "get_sales_summary", {"period": "this_month"}
    return None, None


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        REQUESTS.append(body)
        msgs = body["messages"]
        last = msgs[-1]
        if isinstance(last["content"], str):
            tool, inp = plan(last["content"])
            if tool == "error":
                self.send_response(500)
                self.send_header("content-type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"type":"error","error":{"type":"api_error","message":"boom"}}')
                return
            content = [{"type": "tool_use", "id": f"toolu_{len(REQUESTS)}", "name": tool, "input": inp}] if tool else [{"type": "text", "text": "이 검색으로는 답할 수 없습니다."}]
            stop = "tool_use" if tool else "end_turn"
        else:
            res = json.loads(last["content"][0]["content"])
            content = [{"type": "text", "text": f"찾은 결과는 {res['count']}건입니다."}]
            stop = "end_turn"
        out = {"id": "msg_fake", "type": "message", "role": "assistant", "model": body["model"], "content": content,
               "stop_reason": stop, "stop_sequence": None, "usage": {"input_tokens": 10, "output_tokens": 10}}
        data = json.dumps(out).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


server = ThreadingHTTPServer(("127.0.0.1", 8765), Fake)
threading.Thread(target=server.serve_forever, daemon=True).start()

cid = sql("select id from companies where name like '%대성%' limit 1")
before = int(sql(f"select count(*) from ai_queries where company_id='{cid}'"))
late_n = int(sql(f"select count(*) from molds where company_id='{cid}' and signal='red' and status not in ('done','delivered','cancelled')"))
# 지연 금형이 하나는 있게 (끝나면 되돌림)
late_fix = None
if late_n == 0:
    late_fix = sql(f"select id from molds where company_id='{cid}' and status not in ('done','delivered','cancelled') order by mold_no limit 1")
    sql(f"update molds set signal='red' where id='{late_fix}'")
    late_n = 1
eq_1 = [n for n in sql(f"select name from equipment where company_id='{cid}' and active").split("\n") if "1호기" in n]
manager_uid = sql("select id from auth.users where email='manager@daesung.test'")
manager_role = sql(f"select role from memberships where user_id='{manager_uid}' and company_id='{cid}'")

try:
    with sync_playwright() as p:
        chrome = os.environ.get("CHROME_PATH")
        browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
        errors = []
        c = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", accept_downloads=True)
        a = c.new_page()
        a.on("pageerror", lambda e: errors.append(str(e)))
        login(a, "admin@daesung.test", "newpass123")
        a.goto(f"{BASE}/orders")
        a.wait_for_load_state("networkidle")

        def panel():
            return a.get_by_test_id("ai-panel")

        def ask(text):
            panel().get_by_test_id("ai-input").fill(text)
            panel().get_by_test_id("ai-submit").click()
            expect(panel().get_by_test_id("ai-result")).to_be_visible(timeout=20000)

        # ── 1) 어느 화면에서든 Ctrl+K → 예시 칩
        a.keyboard.press("Control+k")
        expect(panel()).to_be_visible()
        expect(panel().get_by_test_id("ai-example")).to_have_count(6)
        shot(a, "m6-01-panel")
        panel().get_by_test_id("ai-example").filter(has_text="지연 금형").click()
        expect(panel().get_by_test_id("ai-result")).to_be_visible(timeout=20000)
        expect(panel().get_by_test_id("ai-answer")).to_contain_text(f"{late_n}건")
        expect(panel().get_by_test_id("ai-conditions")).to_contain_text("AI가 쓴 조건")
        expect(panel().get_by_test_id("ai-conditions")).to_contain_text("신호등 = 지연")
        expect(panel().get_by_test_id("ai-row")).to_have_count(late_n)
        shot(a, "m6-02-late")
        # 👍 저장
        panel().get_by_test_id("ai-good").click()
        expect(panel().get_by_test_id("ai-good")).to_have_attribute("aria-pressed", "true")
        a.wait_for_timeout(800)
        assert sql(f"select feedback from ai_queries where company_id='{cid}' and question='지연 금형 보여줘' order by created_at desc limit 1") == "1", "👍 저장 안 됨"
        # [화면에서 열기] → 금형 목록에 같은 건수
        panel().get_by_test_id("ai-open-link").click()
        a.wait_for_url(re.compile(r"/molds\?.*late=1"))
        expect(a.locator("table:visible tbody tr")).to_have_count(late_n)

        # ── 2) 되묻기: '1호기' 가 여러 설비 → 칩 → 바로 결과
        a.keyboard.press("Control+k")
        if len(eq_1) >= 2:
            ask("올해 1호기 누가 작업했어?")
            expect(panel().get_by_test_id("ai-clarify-option")).to_have_count(len(eq_1))
            shot(a, "m6-03-clarify")
            panel().get_by_test_id("ai-clarify-option").filter(has_text=eq_1[0]).click()
            expect(panel().get_by_test_id("ai-result")).to_have_attribute("data-mode", "ai", timeout=20000)
            expect(panel().get_by_test_id("ai-conditions")).to_contain_text(f"설비 = {eq_1[0]}")
            expect(panel().get_by_test_id("ai-input")).to_have_value(f"올해 1호기 누가 작업했어? (설비: {eq_1[0]})")
        else:
            print("skip clarify: 1호기 설비가 2개 미만")

        # ── 3) 원가율 90% 넘은 금형 → 엑셀
        ask("이번 달 원가율 90% 넘은 금형")
        expect(panel().get_by_test_id("ai-conditions")).to_contain_text("원가율 = 90% 이상")
        n_cost = panel().get_by_test_id("ai-row").count()
        if n_cost:
            with a.expect_download() as dl:
                panel().get_by_test_id("ai-csv").click()
            text = open(dl.value.path(), encoding="utf-8-sig").read()
            assert text.startswith("금형번호,"), text[:80]
        shot(a, "m6-04-cost")

        # ── 4) AI 오류 → 낱말 검색으로 대신
        mold_no = sql(f"select mold_no from molds where company_id='{cid}' order by mold_no limit 1")
        ask(f"고장 {mold_no}")
        expect(panel().get_by_test_id("ai-result")).to_have_attribute("data-mode", "fallback")
        expect(panel().get_by_test_id("ai-notice")).to_contain_text("잠시 안 됩니다")
        expect(panel().get_by_test_id("ai-table")).to_contain_text(mold_no)
        shot(a, "m6-05-fallback")

        # 최근 검색
        panel().get_by_role("button", name="지우기").click()
        expect(panel().get_by_test_id("ai-recent")).to_contain_text("지연 금형 보여줘")
        a.keyboard.press("Escape")
        expect(panel()).to_have_count(0)

        # ── 5) 작업자: 매출을 물으면 권한 없음, 금액 없음
        sql(f"update memberships set role='worker' where user_id='{manager_uid}' and company_id='{cid}'")
        w = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR").new_page()
        w.on("pageerror", lambda x: errors.append(str(x)))
        login(w, "manager@daesung.test", "test1234b")
        w.goto(f"{BASE}/molds")
        w.wait_for_load_state("networkidle")
        w.keyboard.press("Control+k")
        wp = w.get_by_test_id("ai-panel")
        wp.get_by_test_id("ai-input").fill("이번 달 매출 얼마야?")
        wp.get_by_test_id("ai-submit").click()
        expect(wp.get_by_test_id("ai-result")).to_have_attribute("data-mode", "denied", timeout=20000)
        expect(wp.get_by_test_id("ai-answer")).to_contain_text("권한이 없습니다")
        expect(wp.get_by_test_id("ai-table")).to_have_count(0)
        assert not re.search(r"\d{1,3}(,\d{3})+", wp.get_by_test_id("ai-result").inner_text()), "금액이 보임"
        shot(w, "m6-06-worker-denied")

        assert not errors, errors
        browser.close()
finally:
    if late_fix:
        sql(f"update molds set signal=null where id='{late_fix}'")
    if manager_role:
        sql(f"update memberships set role='{manager_role}' where user_id='{manager_uid}' and company_id='{cid}'")
    server.shutdown()

# ── 6) 기록·도구 확인
after = int(sql(f"select count(*) from ai_queries where company_id='{cid}'"))
assert after - before >= 5, f"기록 {after - before}건"
assert sql(f"select count(*) from ai_queries where company_id='{cid}' and mode='denied' and answer like '권한이 없습니다%'") != "0"
names = {t["name"] for t in REQUESTS[0]["tools"]}
assert names == {"find_molds", "get_mold_detail", "find_work_logs", "get_equipment_status", "find_purchase_orders", "find_changes",
                 "get_cost_summary", "get_sales_summary", "search_documents", "get_kpis"}, names
for r in REQUESTS:
    for m in r["messages"]:
        if isinstance(m["content"], list):
            for b in m["content"]:
                if b.get("type") == "tool_result":
                    assert len(json.loads(b["content"])["rows"]) <= 20, "AI 에게 20줄 넘게 보냄"
# 작업자 매출 질문은 결과가 AI 에게 가지 않았다
assert not any("tool_result" in json.dumps(r["messages"]) and "매출 얼마" in json.dumps(r["messages"], ensure_ascii=False) for r in REQUESTS), "권한 없는 결과가 AI 에게 감"
print("OK m6")
