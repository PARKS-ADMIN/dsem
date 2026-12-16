"""M7 1부 알림(S101)·전체 데이터 내려받기 끝-끝 테스트. e2e_m6.py 다음에 돌린다.
지연 금형·종료 안 된 어제 작업·40분 정지 설비를 만들어 두고 화면을 열면
→ 관리자·사무에게 알림이 한 번씩 생김(작업자는 없음) → 벨 목록 → 누르면 읽음 + 해당 화면 → 다시 점검해도 중복 없음
→ 모두 읽음 → 설정 [전체 데이터 내려받기] zip(표마다 CSV, 비밀 값 없음) → 관리자가 아니면 403
"""
import io, os, re, subprocess, zipfile
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
STACK = os.environ.get("STACK_DIR", "/tmp/mes-stack")
SHOTS = f"{STACK}/shots"
os.makedirs(SHOTS, exist_ok=True)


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


def wait_for(q, want=lambda v: v not in ("", "0"), tries=40):
    import time
    for _ in range(tries):
        v = sql(q)
        if want(v):
            return v
        time.sleep(0.5)
    raise AssertionError(f"기다려도 안 됨: {q} → {v}")


cid = sql("select id from companies where name like '%대성%' limit 1")
admin_uid = sql("select id from auth.users where email='admin@daesung.test'")
manager_uid = sql("select id from auth.users where email='manager@daesung.test'")
worker_uids = sql(f"select string_agg(user_id::text, ',') from memberships where company_id='{cid}' and role='worker'")

# ── 준비: 지연 금형 1개, 어제 시작해서 안 끝난 작업 1개, 40분째 멈춘 설비 1개
mold = sql(f"select id||'|'||mold_no||'|'||coalesce(signal::text,'') from molds where company_id='{cid}' and status not in ('done','delivered','cancelled') and due_date is not null order by mold_no limit 1").split("|")
mold_id, mold_no, old_signal = mold
sql(f"update molds set signal='red' where id='{mold_id}'")
task = sql(f"select t.id||'|'||t.mold_id from mold_tasks t where t.company_id='{cid}' limit 1").split("|")
worker = sql(f"select id from workers where company_id='{cid}' and active order by name limit 1")
eq = sql(f"select id||'|'||name from equipment where company_id='{cid}' and active order by sort, code limit 1").split("|")
eq2 = sql(f"select id from equipment where company_id='{cid}' and active and id <> '{eq[0]}' order by sort, code limit 1")
reason = sql(f"select id from downtime_reasons where company_id='{cid}' order by sort limit 1")
log_id = sql(f"""insert into work_logs (company_id, mold_task_id, mold_id, worker_id, equipment_id, started_at, source)
  values ('{cid}', '{task[0]}', '{task[1]}', '{worker}', '{eq2}', ((now() at time zone 'Asia/Seoul')::date - 1 + time '09:00') at time zone 'Asia/Seoul', 'pc')
  returning id""").splitlines()[0]
dt_id = sql(f"""insert into downtime_events (company_id, equipment_id, reason_id, started_at, source)
  values ('{cid}', '{eq[0]}', '{reason}', now() - interval '40 minutes', 'pc') returning id""").splitlines()[0]
sql(f"update companies set notified_at = null where id='{cid}'")
t0 = sql("select now()")
NEW = f"created_at >= '{t0}'"
before = int(sql(f"select count(*) from notifications where company_id='{cid}'"))
errors = []

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        a = ctx.new_page()
        a.on("pageerror", lambda e: errors.append(str(e)))
        login(a, "admin@daesung.test", "newpass123")

        # ── 1) 화면을 열면 점검 → 알림 생성 (관리자·사무, 작업자 없음)
        # 금형 지연은 같은 납기로 이미 알렸으면 다시 만들지 않으므로 시각 조건 없이 본다
        for kind, ref, cond in [("log_open", log_id, NEW), ("equipment_stop", f"{eq[0]}:%", NEW), ("mold_late", f"{mold_id}:%", "true")]:
            wait_for(f"select count(*) from notifications where {cond} and type='{kind}' and ref_key like '{ref}' and user_id='{admin_uid}'")
            assert sql(f"select count(*) from notifications where {cond} and type='{kind}' and ref_key like '{ref}' and user_id='{manager_uid}'") == "1", kind
            if worker_uids:
                assert sql(f"select count(*) from notifications where type='{kind}' and ref_key like '{ref}' and user_id = any('{{{worker_uids}}}'::uuid[])") == "0", kind
        title = sql(f"select title from notifications where {NEW} and type='equipment_stop' and user_id='{admin_uid}' and ref_key like '{eq[0]}:%'")
        assert title.startswith("설비 정지") and eq[1] in title, title
        assert sql(f"select title from notifications where type='mold_late' and user_id='{admin_uid}' and ref_key like '{mold_id}:%' limit 1") == f"금형 지연 {mold_no}"

        # ── 2) 벨 → 목록 창
        a.goto(f"{BASE}/orders")
        a.wait_for_load_state("networkidle")
        unread = int(sql(f"select count(*) from notifications where user_id='{admin_uid}' and read_at is null"))
        expect(a.get_by_test_id("bell-count")).to_have_text(str(min(unread, 99)) if unread <= 99 else "99+")
        a.get_by_test_id("bell").click()
        panel = a.get_by_test_id("bell-panel")
        expect(panel).to_be_visible()
        expect(panel.get_by_test_id("bell-item").filter(has_text="작업 종료 누락").first).to_be_visible()
        shot(a, "m7-01-bell")
        # 밖을 누르면 닫힘
        a.mouse.click(700, 600)
        expect(panel).to_be_hidden()

        # ── 3) 알림 누르기 → 읽음 + 설비 화면
        a.get_by_test_id("bell").click()
        a.get_by_test_id("bell-item").filter(has_text=f"설비 정지").filter(has_text=eq[1]).first.click()
        a.wait_for_url(f"{BASE}/equipment/{eq[0]}")
        assert sql(f"select count(*) from notifications where {NEW} and type='equipment_stop' and user_id='{admin_uid}' and ref_key like '{eq[0]}:%' and read_at is null") == "0"
        shot(a, "m7-02-open-equipment")

        # ── 4) 다시 점검해도 같은 알림은 또 안 생긴다
        n1 = sql(f"select count(*) from notifications where company_id='{cid}'")
        sql(f"update companies set notified_at = null where id='{cid}'")
        a.goto(f"{BASE}/molds")
        wait_for(f"select count(*) from companies where id='{cid}' and notified_at is not null")
        a.wait_for_timeout(1500)
        assert sql(f"select count(*) from notifications where company_id='{cid}'") == n1, "중복 알림"

        # ── 5) 모두 읽음 → 배지 사라짐
        a.get_by_test_id("bell").click()
        a.get_by_test_id("bell-mark-all").click()
        expect(a.get_by_test_id("bell-count")).to_have_count(0)
        assert sql(f"select count(*) from notifications where user_id='{admin_uid}' and read_at is null") == "0"
        a.goto(f"{BASE}/notifications")
        expect(a.get_by_test_id("notification-item").first).to_be_visible()
        shot(a, "m7-03-list")

        # ── 6) 설정 → 전체 데이터 내려받기
        a.goto(f"{BASE}/settings")
        shot(a, "m7-04-settings")
        with a.expect_download() as dl:
            a.get_by_test_id("export-all").click()
        d = dl.value
        assert re.match(r"dsem-data-\d{4}-\d{2}-\d{2}\.zip$", d.suggested_filename), d.suggested_filename
        z = zipfile.ZipFile(io.BytesIO(open(d.path(), "rb").read()))
        assert z.testzip() is None
        names = set(z.namelist())
        for need in ["companies.csv", "orders.csv", "molds.csv", "work_logs.csv", "sales.csv", "api_keys.csv", "README.txt"]:
            assert need in names, (need, names)
        molds_csv = z.read("molds.csv").decode("utf-8-sig")
        assert molds_csv.splitlines()[0].startswith("id,") and "mold_no" in molds_csv.splitlines()[0]
        assert mold_no in molds_csv
        n_molds = int(sql(f"select count(*) from molds where company_id='{cid}'"))
        assert len([l for l in molds_csv.splitlines()[1:] if l]) >= n_molds
        alltext = "".join(z.read(n).decode("utf-8-sig") for n in names)
        for secret in ["key_hash", "token_hash", "pin_hash"]:
            assert secret not in alltext, secret
        # 다른 회사 데이터 없음
        other = sql("select mold_no from molds where company_id <> (select id from companies where name like '%대성%' limit 1) limit 1")
        if other:
            assert other not in alltext, "다른 회사 데이터"
        print("zip files", len(names))

        # ── 7) 관리자가 아니면 내려받기 불가
        m = browser.new_context(viewport={"width": 1280, "height": 860}).new_page()
        login(m, "manager@daesung.test", "test1234b")
        m.goto(f"{BASE}/settings")
        expect(m.get_by_test_id("export-all")).to_have_count(0)
        r = m.request.get(f"{BASE}/settings/export")
        assert r.status == 403, r.status
        # 사무도 벨에 같은 알림
        m.goto(f"{BASE}/orders")
        m.get_by_test_id("bell").click()
        expect(m.get_by_test_id("bell-panel").get_by_test_id("bell-item").filter(has_text="작업 종료 누락").first).to_be_visible()
        browser.close()
finally:
    sql(f"delete from work_logs where id='{log_id}'")
    sql(f"delete from downtime_events where id='{dt_id}'")
    sql(f"update molds set signal={'null' if not old_signal else repr(old_signal)} where id='{mold_id}'")

assert not errors, errors
print("OK m7")
