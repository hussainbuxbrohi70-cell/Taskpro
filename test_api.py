#!/usr/bin/env python3
"""End-to-end API test for TaskPro. Starts a real server on a temp database.

Run:  python3 tests/test_api.py
"""
import http.cookiejar
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADMIN_EMAIL, ADMIN_PW = "boss@example.com", "AdminPass123"
PASSED, FAILED = [], []


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


class Client(object):
    def __init__(self, base):
        self.base = base
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def call(self, method, path, body=None, headers=None, raw=False):
        hdrs = {"X-Requested-With": "TaskPro"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            hdrs["Content-Type"] = "application/json"
        hdrs.update(headers or {})
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=hdrs)
        try:
            resp = self.opener.open(req, timeout=20)
        except urllib.error.HTTPError as e:
            resp = e
        payload = resp.read()
        if raw:
            return resp.status if hasattr(resp, "status") else resp.code, payload, resp.headers
        try:
            return resp.code, json.loads(payload.decode() or "{}")
        except ValueError:
            return resp.code, {"_raw": payload.decode(errors="replace")}

    get = lambda self, p, **k: self.call("GET", p, **k)
    post = lambda self, p, b=None, **k: self.call("POST", p, b if b is not None else {}, **k)
    put = lambda self, p, b=None, **k: self.call("PUT", p, b if b is not None else {}, **k)
    delete = lambda self, p, **k: self.call("DELETE", p, **k)


def check(name, cond, extra=""):
    (PASSED if cond else FAILED).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name + ("" if cond else "   <-- " + str(extra)))


def mailbox_link(client, kind, email):
    code, body, _ = client.get("/dev/mailbox", raw=True)
    text = body.decode()
    articles = re.findall(r"<article>(.*?)</article>", text, re.S)
    for art in articles:  # newest first
        if email in art and kind in art:
            m = re.search(r"token=([A-Za-z0-9_\-]+)", art)
            if m:
                return m.group(1)
    return None


def main():
    port = free_port()
    tmp = tempfile.mkdtemp(prefix="taskpro-test-")
    env = dict(os.environ, TASKPRO_DATA_DIR=tmp, PORT=str(port), TASKPRO_ADMIN_EMAIL=ADMIN_EMAIL,
               TASKPRO_ADMIN_PASSWORD=ADMIN_PW, TASKPRO_HOST="127.0.0.1")
    env.pop("TASKPRO_SMTP_HOST", None)
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "server.py")], env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=ROOT)
    base = "http://127.0.0.1:%d" % port
    for _ in range(60):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.5).close()
            break
        except OSError:
            time.sleep(0.2)
    try:
        run(base)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
    print("\n%d passed, %d failed" % (len(PASSED), len(FAILED)))
    if FAILED:
        print("Failed:", ", ".join(FAILED))
        sys.exit(1)


def run(base):
    anon = Client(base)
    print("Config & security basics")
    c, d = anon.get("/api/config")
    check("config endpoint works and dev mailbox is available on localhost", c == 200 and d.get("dev_mailbox") is True, d)
    c, d = anon.get("/api/auth/me")
    check("anonymous /me returns user=null", c == 200 and d.get("user") is None, d)
    c, d = anon.get("/api/dashboard")
    check("dashboard requires login (401)", c == 401, (c, d))
    c, d = anon.call("POST", "/api/auth/login", {"email": "a@b.co", "password": "x"}, headers={"X-Requested-With": ""})
    check("POST without CSRF header is blocked (403)", c == 403, (c, d))
    c, d = anon.call("POST", "/api/auth/login", {"email": "a@b.co", "password": "x"}, headers={"Origin": "http://evil.example"})
    check("cross-origin POST is blocked (403)", c == 403, (c, d))
    c, d = anon.get("/api/admin/stats")
    check("admin API requires login (401)", c == 401, (c, d))

    print("Registration")
    c, d = anon.post("/api/auth/register", {"name": "A", "email": "bad", "phone": "12", "password": "short", "confirm": "x"})
    check("registration validates every field (422)", c == 422 and set(d["fields"]) >= {"name", "email", "phone", "password"}, d)
    c, d = anon.post("/api/auth/register", {"name": "Ali Khan", "email": "ali@example.com", "phone": "+92 300 1234567",
                                           "password": "Secret123", "confirm": "Secret124"})
    check("password mismatch rejected", c == 422 and "confirm" in d.get("fields", {}), d)
    c, d = anon.post("/api/auth/register", {"name": "Ali Khan", "email": "ali@example.com", "phone": "+92 300 1234567",
                                           "password": "Secret123", "confirm": "Secret123"})
    check("registration succeeds (201)", c == 201 and d.get("ok"), d)
    c, d = anon.post("/api/auth/register", {"name": "Ali Khan", "email": "ALI@example.com", "phone": "+92 300 1234567",
                                           "password": "Secret123", "confirm": "Secret123"})
    check("duplicate email (case-insensitive) rejected (409)", c == 409, (c, d))

    print("Email verification and login")
    c, d = anon.post("/api/auth/login", {"email": "ali@example.com", "password": "Secret123"})
    check("login blocked until email verified", c == 403 and d.get("code") == "unverified", d)
    token = mailbox_link(anon, "verify-email", "ali@example.com")
    check("verification email was delivered to dev mailbox", token is not None)
    c, d = anon.post("/api/auth/verify-email", {"token": "not-a-real-token"})
    check("bogus verification token rejected", c == 400, d)
    c, d = anon.post("/api/auth/verify-email", {"token": token})
    check("verification link works", c == 200 and d.get("ok"), d)
    c, d = anon.post("/api/auth/verify-email", {"token": token})
    check("verification link is idempotent after success", c == 200, d)
    c, d = anon.post("/api/auth/login", {"email": "ali@example.com", "password": "WrongPass1"})
    check("wrong password rejected (401)", c == 401, d)

    ali = Client(base)
    c, d = ali.post("/api/auth/login", {"email": "ali@example.com", "password": "Secret123", "remember": True})
    check("login succeeds and redirects users to /dashboard", c == 200 and d.get("redirect") == "/dashboard", d)
    cookie = [ck for ck in ali.jar if ck.name == "taskpro_session"]
    check("session cookie is HttpOnly", bool(cookie) and cookie[0].has_nonstandard_attr("HttpOnly"))
    c, d = ali.get("/api/auth/me")
    check("/me returns the logged-in user without password hash", c == 200 and d["user"]["email"] == "ali@example.com"
          and "password_hash" not in json.dumps(d), d)

    print("Dashboard & task ordering")
    c, d = ali.get("/api/dashboard")
    s = d.get("stats", {})
    check("dashboard: 100 total, 0 completed, 100 pending, 0%", (s.get("total"), s.get("completed"), s.get("pending"), s.get("progress")) == (100, 0, 100, 0), s)
    c, d = ali.get("/api/tasks")
    tasks = d["tasks"]
    check("100 tasks listed", len(tasks) == 100)
    check("Task 1 available, Task 2 locked", tasks[0]["status"] == "available" and tasks[1]["status"] == "locked"
          and all(t["status"] == "locked" for t in tasks[1:]))
    t1, t2, t3 = tasks[0]["id"], tasks[1]["id"], tasks[2]["id"]
    c, d = ali.get("/api/tasks/%d" % t2)
    check("locked task details are refused (403)", c == 403 and d.get("code") == "locked" and "instructions" not in d, d)
    c, d = ali.post("/api/tasks/%d/start" % t2)
    check("cannot start a locked task (403)", c == 403, d)
    c, d = ali.post("/api/tasks/%d/submit" % t2, {"content": "I am trying to skip ahead to this locked task right now."})
    check("cannot submit a locked task (403)", c == 403, (c, d))
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": "I never pressed start but I am submitting this long answer anyway."})
    check("cannot submit before starting (409)", c == 409 and d.get("code") == "not_started", d)
    c, d = ali.get("/api/tasks/%d" % t1)
    check("available task details include instructions and requirements",
          c == 200 and len(d["task"]["instructions"]) >= 3 and len(d["task"]["requirements"]) >= 3 and d["status"] == "available", d)
    c, d = ali.post("/api/tasks/%d/start" % t1)
    check("start Task 1", c == 200 and d.get("status") == "in_progress", d)
    c, d = ali.post("/api/tasks/%d/start" % t1)
    check("starting twice is harmless", c == 200, d)
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": "too short"})
    check("short submission rejected by server (422)", c == 422 and "content" in d.get("fields", {}), d)
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"})
    check("filler submission rejected (422)", c == 422, d)
    long_text = "I introduced myself as a student who wants to learn planning, and my three goals are to finish every task, build a daily routine, and share what I learn."
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": long_text, "link": "javascript:alert(1)"})
    check("non-http link rejected (422)", c == 422 and "link" in d.get("fields", {}), d)
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": long_text, "link": "https://docs.example.com/my-intro"})
    check("valid submission accepted (201)", c == 201, d)
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": long_text + " Second try."})
    check("second submission while pending refused (409)", c == 409 and d.get("code") == "pending_review", d)
    c, d = ali.get("/api/tasks")
    check("task 2 stays locked while task 1 awaits approval", d["tasks"][0]["status"] == "in_progress"
          and d["tasks"][0]["review"] == "pending" and d["tasks"][1]["status"] == "locked", d["tasks"][:2])

    print("Admin security")
    c, d = ali.get("/api/admin/stats")
    check("normal user cannot call admin API (403)", c == 403, (c, d))
    c, d = ali.get("/api/admin/users")
    check("normal user cannot list users (403)", c == 403, (c, d))
    c, d = ali.post("/api/admin/submissions/1/review", {"decision": "approve"})
    check("user cannot approve their own submission (403)", c == 403, (c, d))
    c, d = ali.post("/api/auth/login", {"email": ADMIN_EMAIL, "password": ADMIN_PW})
    check("re-login as admin on same client works", c == 200 and d["user"]["role"] == "admin", d)
    admin = Client(base)
    c, d = admin.post("/api/auth/login", {"email": ADMIN_EMAIL, "password": ADMIN_PW})
    check("admin login redirects to /admin", c == 200 and d.get("redirect") == "/admin", d)
    c, d = admin.get("/api/admin/stats")
    st = d.get("stats", {})
    check("admin stats: 1 user, 1 pending submission, 100 tasks", (st.get("users"), st.get("pending"), st.get("tasks")) == (1, 1, 100), d)
    check("admin stats include 14-day chart data", len(d["chart"]["days"]) == 14 and len(d["chart"]["signups"]) == 14)
    c, d = admin.get("/api/admin/users?q=ali")
    check("admin can search users", c == 200 and d["total"] == 1 and d["items"][0]["email"] == "ali@example.com", d)
    uid = d["items"][0]["id"]
    c, d = admin.get("/api/admin/users/%d" % uid)
    check("admin can view a user's profile and submissions", c == 200 and len(d["submissions"]) == 1 and d["stats"]["completed"] == 0, d)
    c, d = admin.get("/api/admin/submissions?status=pending")
    sid = d["items"][0]["id"]
    check("admin sees pending submission", d["total"] == 1 and d["items"][0]["task_number"] == 1, d)
    c, d = admin.get("/api/admin/submissions/%d" % sid)
    check("admin can open full submission", c == 200 and d["submission"]["content"] == long_text, d)
    c, d = admin.post("/api/admin/submissions/%d/review" % sid, {"decision": "reject", "feedback": ""})
    check("rejection requires feedback (422)", c == 422, d)
    c, d = admin.post("/api/admin/submissions/%d/review" % sid, {"decision": "reject", "feedback": "Please add your three goals as a numbered list."})
    check("admin rejects with feedback", c == 200, d)
    c, d = admin.post("/api/admin/submissions/%d/review" % sid, {"decision": "approve"})
    check("a reviewed submission cannot be reviewed again (409)", c == 409, d)
    c, d = ali.post("/api/auth/login", {"email": "ali@example.com", "password": "Secret123"})
    c, d = ali.get("/api/tasks/%d" % t1)
    check("user sees rejection feedback and can resubmit", d["review"] == "rejected" and "numbered list" in d["feedback"] and d["status"] == "in_progress", d)
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": long_text})
    check("resubmitting the identical text is refused", c == 422, d)
    better = "1. Finish all 100 tasks. 2. Build a daily routine of one hour. 3. Share what I learn with a friend. I am a student."
    c, d = ali.post("/api/tasks/%d/submit" % t1, {"content": better})
    check("improved resubmission accepted", c == 201, d)
    c, d = admin.get("/api/admin/submissions?status=pending")
    sid2 = d["items"][0]["id"]
    c, d = admin.post("/api/admin/submissions/%d/review" % sid2, {"decision": "approve"})
    check("admin approves", c == 200 and "unlocked" in d["message"], d)
    c, d = ali.get("/api/tasks")
    check("approval unlocks Task 2 automatically", d["tasks"][0]["status"] == "completed" and d["tasks"][1]["status"] == "available"
          and d["tasks"][2]["status"] == "locked", [t["status"] for t in d["tasks"][:3]])
    c, d = ali.get("/api/dashboard")
    s = d["stats"]
    check("dashboard progress updated (1 done, 99 pending, 1%)", (s["completed"], s["pending"], s["progress"]) == (1, 99, 1.0), s)
    check("dashboard names the current task as Task 2", d["current"]["number"] == 2 and d["current"]["status"] == "available", d["current"])
    c, d = ali.post("/api/tasks/%d/start" % t3)
    check("still cannot jump to Task 3", c == 403, d)
    c, d = ali.post("/api/tasks/%d/start" % t1)
    check("cannot restart a completed task (409)", c == 409, d)
    ali.post("/api/tasks/%d/start" % t2)
    c, d = ali.post("/api/tasks/%d/submit" % t2, {"content": better})
    check("same answer reused for another task is refused", c == 422, d)

    print("Admin task management")
    c, d = admin.post("/api/admin/tasks", {"title": "x", "description": "short", "instructions": "", "requirements": ""})
    check("task creation validated (422)", c == 422 and len(d["fields"]) >= 3, d)
    c, d = admin.post("/api/admin/tasks", {"title": "Extra bonus task", "description": "A bonus task added by the administrator.",
                                           "instructions": "Do the work\nWrite it up", "requirements": "Be honest", "min_chars": 40})
    check("admin adds a task (auto number 101)", c == 201 and d["number"] == 101, d)
    new_id = d["id"]
    c, d = admin.post("/api/admin/tasks", {"number": 101, "title": "Duplicate number", "description": "This number is already used.",
                                           "instructions": "x y", "requirements": "z"})
    check("duplicate task number refused (409)", c == 409, d)
    c, d = admin.put("/api/admin/tasks/%d" % new_id, {"title": "Extra bonus task v2", "description": "Edited description for the bonus task.",
                                                      "instructions": ["One", "Two"], "requirements": "Be honest", "min_chars": 50})
    check("admin edits a task", c == 200, d)
    c, d = admin.get("/api/admin/tasks?q=bonus")
    check("admin can search tasks and sees edit", d["total"] == 1 and d["items"][0]["title"].endswith("v2") and d["items"][0]["min_chars"] == 50, d)
    c, d = ali.get("/api/dashboard")
    check("new task raises the user's total to 101", d["stats"]["total"] == 101, d["stats"])
    c, d = admin.delete("/api/admin/tasks/%d" % new_id)
    check("admin deletes a task", c == 200, d)
    c, d = ali.get("/api/dashboard")
    check("total back to 100 after delete", d["stats"]["total"] == 100)
    c, d = ali.post("/api/admin/tasks", {"title": "Hack", "description": "A user trying to add tasks.", "instructions": "x", "requirements": "y"})
    check("normal user cannot add tasks (403)", c == 403, d)

    print("Admin user management")
    c, d = admin.get("/api/admin/submissions?status=approved")
    check("admin can view completed tasks", d["total"] == 1 and d["counts"]["approved"] == 1, d)
    c, d = admin.post("/api/admin/users/%d/action" % uid, {"action": "suspend"})
    check("admin suspends a user", c == 200 and d["user"]["status"] == "suspended", d)
    c, d = ali.get("/api/auth/me")
    check("suspended user's session is killed immediately", d.get("user") is None, d)
    c, d = Client(base).post("/api/auth/login", {"email": "ali@example.com", "password": "Secret123"})
    check("suspended user cannot log in (403)", c == 403 and d.get("code") == "suspended", d)
    c, d = admin.post("/api/admin/users/%d/action" % uid, {"action": "activate"})
    check("admin re-activates the user", c == 200 and d["user"]["status"] == "active", d)
    c, d = admin.get("/api/admin/users")
    admin_id = [u for u in d["items"] if u["role"] == "admin"][0]["id"]
    c, d = admin.post("/api/admin/users/%d/action" % admin_id, {"action": "delete"})
    check("admin cannot delete themselves", c == 400, d)
    c, d = admin.get("/api/admin/activity")
    actions = set(i["action"] for i in d["items"])
    check("activity log tracks key events", {"register", "login", "task_submit", "submission_approved", "submission_rejected",
                                            "user_suspended", "task_created", "admin_denied"} <= actions, sorted(actions))

    print("Password reset")
    bob = Client(base)
    bob.post("/api/auth/register", {"name": "Sara Ahmed", "email": "sara@example.com", "phone": "03001234567",
                                    "password": "Passw0rd1", "confirm": "Passw0rd1"})
    c, d = anon.post("/api/auth/forgot", {"email": "nobody@example.com"})
    check("forgot-password does not reveal unknown emails", c == 200 and d.get("ok"), d)
    c, d = anon.post("/api/auth/forgot", {"email": "not-an-email"})
    check("forgot-password validates email format", c == 422, d)
    c, d = anon.post("/api/auth/forgot", {"email": "ali@example.com"})
    check("forgot-password for a real account responds the same way", c == 200 and d.get("ok"), d)
    rtoken = mailbox_link(anon, "reset-password", "ali@example.com")
    check("reset email delivered", rtoken is not None)
    c, d = anon.post("/api/auth/reset-check", {"token": rtoken})
    check("reset token is valid", c == 200, d)
    c, d = anon.post("/api/auth/reset", {"token": rtoken, "password": "weak", "confirm": "weak"})
    check("weak new password rejected without burning the token", c == 422, d)
    c, d = anon.post("/api/auth/reset", {"token": rtoken, "password": "NewSecret456", "confirm": "Different456"})
    check("mismatched confirmation rejected", c == 422, d)
    ali2 = Client(base)
    ali2.post("/api/auth/login", {"email": "ali@example.com", "password": "Secret123"})
    c, d = anon.post("/api/auth/reset", {"token": rtoken, "password": "NewSecret456", "confirm": "NewSecret456"})
    check("password reset succeeds", c == 200 and d.get("ok"), d)
    c, d = ali2.get("/api/auth/me")
    check("all old sessions are invalidated after reset", d.get("user") is None, d)
    c, d = anon.post("/api/auth/reset", {"token": rtoken, "password": "Another789x", "confirm": "Another789x"})
    check("reset link cannot be used twice", c == 400, d)
    c, d = Client(base).post("/api/auth/login", {"email": "ali@example.com", "password": "Secret123"})
    check("old password no longer works", c == 401, d)
    ali3 = Client(base)
    c, d = ali3.post("/api/auth/login", {"email": "ali@example.com", "password": "NewSecret456"})
    check("new password works", c == 200, d)
    check("progress survived the reset", ali3.get("/api/dashboard")[1]["stats"]["completed"] == 1)

    print("Profile")
    c, d = ali3.put("/api/profile", {"name": "Ali R. Khan", "phone": "+92 321 5551234"})
    check("profile name/phone update", c == 200 and d["user"]["name"] == "Ali R. Khan", d)
    c, d = ali3.put("/api/profile", {"name": "<script>alert(1)</script>", "phone": "+92 321 5551234"})
    stored = ali3.get("/api/profile")[1]["user"]["name"]
    check("profile stores name as plain text (escaped on render)", c == 200 and stored == "<script>alert(1)</script>")
    ali3.put("/api/profile", {"name": "Ali R. Khan", "phone": "+92 321 5551234"})
    c, d = ali3.post("/api/profile/password", {"current": "bad", "password": "Brand9New", "confirm": "Brand9New"})
    check("password change needs the correct current password", c == 422 and "current" in d["fields"], d)
    c, d = ali3.post("/api/profile/password", {"current": "NewSecret456", "password": "Brand9New", "confirm": "Brand9New"})
    check("password change works", c == 200, d)
    c, d = ali3.get("/api/profile")
    check("profile lists completed tasks", len(d["completed"]) == 1 and d["completed"][0]["number"] == 1, d)

    print("Brute-force protection")
    victim = Client(base)
    codes = [victim.post("/api/auth/login", {"email": "sara@example.com", "password": "Wrong%d9" % i})[0] for i in range(7)]
    check("account locks after repeated failures (429)", 429 in codes and codes[0] == 401, codes)

    print("Static files")
    c, body, hdr = anon.get("/", raw=True)
    check("index.html is served", c == 200 and b"TaskPro" in body, c)
    check("security headers present", "default-src 'self'" in (hdr.get("Content-Security-Policy") or "")
          and hdr.get("X-Frame-Options") == "DENY")
    for p in ("/../server.py", "/%2e%2e/server.py", "/..%2fserver.py", "/css/../../server.py"):
        c, body, _ = anon.get(p, raw=True)
        check("path traversal blocked: " + p, b"hashlib" not in body and c in (200, 404), c)
    c, body, _ = anon.get("/dev/mailbox", raw=True)
    check("dev mailbox renders", c == 200 and b"Dev Mailbox" in body)


if __name__ == "__main__":
    main()
