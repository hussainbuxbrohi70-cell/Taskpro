#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
TaskPro - full-stack task management platform.

Backend + static file server using only the Python standard library
(http.server, sqlite3, hashlib, smtplib). No packages to install.

Run:   python3 server.py
Open:  http://localhost:8000
"""
import getpass
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import smtplib
import sqlite3
import sys
import threading
import time
import traceback
from contextlib import contextmanager
from email.message import EmailMessage
from html import escape as h_esc
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

import seed_tasks

# --------------------------------------------------------------------------
# Configuration (environment variables)
# --------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("TASKPRO_DATA_DIR", os.path.join(BASE_DIR, "data"))
DB_PATH = os.path.join(DATA_DIR, "taskpro.db")
STATIC_DIR = os.path.realpath(os.path.join(BASE_DIR, "static"))
# If the repo was uploaded without folders (everything in one directory), serve the frontend from there.
FLAT_MODE = not os.path.isdir(STATIC_DIR) and os.path.isfile(os.path.join(BASE_DIR, "index.html"))
FLAT_FILES = {"index.html", "style.css", "core.js", "admin.js", "earn.js", "start.js"}

# On hosting platforms (PORT is provided) listen on all interfaces; locally stay on localhost.
HOST = os.environ.get("TASKPRO_HOST", "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")
PORT = int(os.environ.get("PORT", os.environ.get("TASKPRO_PORT", "8000")))
BASE_URL = (os.environ.get("TASKPRO_BASE_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "http://localhost:%d" % PORT).rstrip("/")
TRUST_PROXY = os.environ.get("TASKPRO_TRUST_PROXY", "1" if os.environ.get("RENDER") else "0") == "1"
# Email verification is ON by default. Set TASKPRO_REQUIRE_EMAIL_VERIFY=0 ONLY if you have no email server
# (new accounts are then marked verified immediately).
REQUIRE_EMAIL_VERIFY = os.environ.get("TASKPRO_REQUIRE_EMAIL_VERIFY", "1") != "0"
SECURE_COOKIES = os.environ.get("TASKPRO_SECURE_COOKIES", "1" if BASE_URL.startswith("https://") else "0") == "1"

SMTP_HOST = os.environ.get("TASKPRO_SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("TASKPRO_SMTP_PORT", "587"))
SMTP_USER = os.environ.get("TASKPRO_SMTP_USER", "")
SMTP_PASSWORD = os.environ.get("TASKPRO_SMTP_PASSWORD", "")
SMTP_FROM = os.environ.get("TASKPRO_SMTP_FROM", "TaskPro <no-reply@taskpro.local>")
SMTP_SSL = os.environ.get("TASKPRO_SMTP_SSL", "0") == "1"
SMTP_STARTTLS = os.environ.get("TASKPRO_SMTP_STARTTLS", "1") == "1"

SESSION_COOKIE = "taskpro_session"
SESSION_TTL = 12 * 3600
REMEMBER_TTL = 30 * 86400
VERIFY_TTL = 24 * 3600
RESET_TTL = 30 * 60
MAX_BODY = 64 * 1024

SECURITY_HEADERS = [
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
    ("Referrer-Policy", "same-origin"),
    ("Permissions-Policy", "camera=(), microphone=(), geolocation=()"),
    ("Cross-Origin-Opener-Policy", "same-origin"),
    ("Content-Security-Policy",
     "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
     "script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; "
     "form-action 'self'; object-src 'none'"),
]

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$")
CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
LINK_RE = re.compile(r"^https?://[^\s<>\"']+$", re.I)


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------
def now():
    return int(time.time())


class ApiError(Exception):
    def __init__(self, status, message, code=None, fields=None, extra=None):
        Exception.__init__(self, message)
        self.status = status
        self.message = message
        self.code = code
        self.fields = fields or {}
        self.extra = extra or {}


def clean_text(v):
    """Strip control characters (keeps newlines/tabs) and surrounding space."""
    if not isinstance(v, str):
        return ""
    return CTRL_RE.sub("", v).replace("\r\n", "\n").replace("\r", "\n").strip()


def clean_line(v):
    """Single-line text with collapsed whitespace."""
    return re.sub(r"\s+", " ", clean_text(v))


def split_lines(v, max_len=500, max_items=30):
    if isinstance(v, list):
        items = [clean_line(x) for x in v if isinstance(x, str)]
    else:
        items = [clean_line(x) for x in clean_text(v).split("\n")]
    items = [x for x in items if x]
    if any(len(x) > max_len for x in items):
        raise ValueError("Each line must be at most %d characters." % max_len)
    if len(items) > max_items:
        raise ValueError("Please use at most %d lines." % max_items)
    return items


def like_pattern(q):
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def to_int(v, default=None):
    try:
        if isinstance(v, bool):
            return default
        return int(v)
    except (TypeError, ValueError):
        return default


# --------------------------------------------------------------------------
# Database
# --------------------------------------------------------------------------
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
    email_verified INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    last_login INTEGER
);
CREATE TABLE IF NOT EXISTS sessions(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    ip TEXT,
    user_agent TEXT
);
CREATE TABLE IF NOT EXISTS email_tokens(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset')),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
);
CREATE TABLE IF NOT EXISTS tasks(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number INTEGER NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    instructions TEXT NOT NULL,
    requirements TEXT NOT NULL,
    min_chars INTEGER NOT NULL DEFAULT 60,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS task_starts(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, task_id)
);
CREATE TABLE IF NOT EXISTS submissions(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    link TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
    feedback TEXT NOT NULL DEFAULT '',
    submitted_at INTEGER NOT NULL,
    reviewed_at INTEGER,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_submission ON submissions(user_id, task_id) WHERE status='pending';
CREATE UNIQUE INDEX IF NOT EXISTS one_approved_submission ON submissions(user_id, task_id) WHERE status='approved';
CREATE INDEX IF NOT EXISTS idx_sub_status ON submissions(status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_sub_user ON submissions(user_id);
CREATE TABLE IF NOT EXISTS activity(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_created ON activity(created_at);
CREATE TABLE IF NOT EXISTS rate_limits(
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    window_start INTEGER NOT NULL,
    locked_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS outbox(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS earn_tasks(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    sponsor TEXT NOT NULL,
    description TEXT NOT NULL,
    instructions TEXT NOT NULL,
    requirements TEXT NOT NULL DEFAULT '',
    reward INTEGER NOT NULL CHECK(reward>=0),
    sponsor_pays INTEGER NOT NULL CHECK(sponsor_pays>=0),
    slots INTEGER NOT NULL CHECK(slots>=1),
    min_chars INTEGER NOT NULL DEFAULT 30,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','closed')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS earn_submissions(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES earn_tasks(id) ON DELETE RESTRICT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    link TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
    feedback TEXT NOT NULL DEFAULT '',
    submitted_at INTEGER NOT NULL,
    reviewed_at INTEGER,
    reviewed_by INTEGER,
    reward_paid INTEGER NOT NULL DEFAULT 0,
    sponsor_paid INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_earn_sub_active ON earn_submissions(task_id, user_id) WHERE status IN ('pending','approved');
CREATE TABLE IF NOT EXISTS wallet_tx(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('earn','withdraw','refund','adjust')),
    note TEXT NOT NULL DEFAULT '',
    ref_id INTEGER,
    created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_wallet_earn ON wallet_tx(kind, ref_id) WHERE kind='earn';
CREATE INDEX IF NOT EXISTS ix_wallet_user ON wallet_tx(user_id, id);
CREATE TABLE IF NOT EXISTS withdrawals(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK(amount>0),
    method TEXT NOT NULL,
    account TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','rejected')),
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    processed_at INTEGER,
    processed_by INTEGER
);
"""


def get_conn():
    conn = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def transaction(conn):
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield
        conn.execute("COMMIT")
    except BaseException:
        conn.execute("ROLLBACK")
        raise


def init_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = get_conn()
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.executescript(SCHEMA)
        count = conn.execute("SELECT COUNT(*) FROM tasks").fetchone()[0]
        if count == 0:
            t = now()
            with transaction(conn):
                for task in seed_tasks.TASKS:
                    conn.execute(
                        "INSERT INTO tasks(number,title,description,instructions,requirements,min_chars,created_at,updated_at)"
                        " VALUES(?,?,?,?,?,?,?,?)",
                        (task["number"], task["title"], task["description"], task["instructions"],
                         task["requirements"], task["min_chars"], t, t))
            print("[setup] Seeded %d tasks." % len(seed_tasks.TASKS))
        bootstrap_admin(conn)
    finally:
        conn.close()


# --------------------------------------------------------------------------
# Passwords and tokens
# --------------------------------------------------------------------------
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2 ** 14, 8, 1
PBKDF2_ITER = 390000


def hash_password(password):
    salt = secrets.token_bytes(16)
    try:
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P,
                            dklen=32, maxmem=64 * 1024 * 1024)
        return "scrypt$%d$%d$%d$%s$%s" % (SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.hex(), dk.hex())
    except (AttributeError, ValueError):
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITER, dklen=32)
        return "pbkdf2$%d$%s$%s" % (PBKDF2_ITER, salt.hex(), dk.hex())


def verify_password(password, stored):
    try:
        parts = stored.split("$")
        if parts[0] == "scrypt":
            _, n, r, p, salt, dk = parts
            expected = bytes.fromhex(dk)
            calc = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt), n=int(n), r=int(r),
                                  p=int(p), dklen=len(expected), maxmem=64 * 1024 * 1024)
            return hmac.compare_digest(calc, expected)
        if parts[0] == "pbkdf2":
            _, it, salt, dk = parts
            expected = bytes.fromhex(dk)
            calc = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), int(it),
                                       dklen=len(expected))
            return hmac.compare_digest(calc, expected)
    except Exception:
        pass
    return False


DUMMY_HASH = hash_password(secrets.token_urlsafe(16))  # equalises timing for unknown emails


def new_token():
    return secrets.token_urlsafe(32)


def token_hash(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def password_error(password, email=""):
    if not isinstance(password, str) or not password:
        return "Password is required."
    if len(password) < 8:
        return "Password must be at least 8 characters."
    if len(password) > 128:
        return "Password must be at most 128 characters."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "Password must contain at least one letter and one number."
    if email and password.lower() == email.lower():
        return "Password must not be the same as your email."
    return None


def name_error(name):
    if len(name) < 2 or len(name) > 60:
        return "Name must be between 2 and 60 characters."
    if not re.search(r"[^\W\d_]", name):
        return "Name must contain letters."
    return None


def phone_error(phone, required=True):
    if not phone:
        return "Mobile number is required." if required else None
    if not re.match(r"^\+?[0-9][0-9\s\-()]{5,19}$", phone):
        return "Enter a valid mobile number (for example +92 300 1234567)."
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 7 or len(digits) > 15:
        return "Mobile number must have 7 to 15 digits."
    return None


# --------------------------------------------------------------------------
# Rate limiting, activity log, email
# --------------------------------------------------------------------------
def rl_locked_for(conn, key):
    row = conn.execute("SELECT locked_until FROM rate_limits WHERE key=?", (key,)).fetchone()
    if row and row["locked_until"] > now():
        return row["locked_until"] - now()
    return 0


def rl_hit(conn, key, limit, window, lock):
    """Count one event. Locks the key for `lock` seconds when `limit` is exceeded in `window`."""
    t = now()
    row = conn.execute("SELECT * FROM rate_limits WHERE key=?", (key,)).fetchone()
    if row is None or t - row["window_start"] > window:
        conn.execute("INSERT OR REPLACE INTO rate_limits(key,count,window_start,locked_until) VALUES(?,?,?,0)",
                     (key, 1, t))
        return 0
    count = row["count"] + 1
    locked = row["locked_until"]
    if count > limit:
        locked = t + lock
    conn.execute("UPDATE rate_limits SET count=?, locked_until=? WHERE key=?", (count, locked, key))
    return max(0, locked - t)


def rl_clear(conn, key):
    conn.execute("DELETE FROM rate_limits WHERE key=?", (key,))


def check_rate(conn, key, limit, window, lock, message):
    """Count one event for `key` and raise 429 when the key is locked.

    Runs in its own short transaction (so the counter survives the error) and
    therefore must be called *outside* any other transaction.
    """
    with transaction(conn):
        left = rl_locked_for(conn, key)
        if not left:
            left = rl_hit(conn, key, limit, window, lock)
    if left:
        raise ApiError(429, "%s Try again in %d minute(s)." % (message, max(1, (left + 59) // 60)), code="rate_limited")


def log_activity(conn, subject_id, actor_name, action, detail="", ip=""):
    conn.execute("INSERT INTO activity(user_id,actor_name,action,detail,ip,created_at) VALUES(?,?,?,?,?,?)",
                 (subject_id, actor_name or "", action, (detail or "")[:300], ip or "", now()))


def email_html(heading, intro, button, url, outro):
    return (
        '<div style="font-family:Arial,Helvetica,sans-serif;background:#f4f7fc;padding:24px">'
        '<div style="max-width:520px;margin:auto;background:#fff;border-radius:14px;padding:32px;border:1px solid #e1e8f4">'
        '<div style="font-size:22px;font-weight:700;color:#2563eb;margin-bottom:18px">TaskPro</div>'
        '<h2 style="margin:0 0 12px;color:#0f1b33">%s</h2>'
        '<p style="color:#46557a;line-height:1.6">%s</p>'
        '<p style="margin:26px 0"><a href="%s" style="background:#2563eb;color:#fff;padding:12px 22px;'
        'border-radius:10px;text-decoration:none;font-weight:600">%s</a></p>'
        '<p style="color:#6b7a99;font-size:13px;line-height:1.6">%s<br>If the button does not work, copy this link:<br>%s</p>'
        '</div></div>') % (h_esc(heading), h_esc(intro), h_esc(url, quote=True), h_esc(button), h_esc(outro), h_esc(url))


def _smtp_send(to, subject, text, html):
    try:
        msg = EmailMessage()
        msg["From"] = SMTP_FROM
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(text)
        msg.add_alternative(html, subtype="html")
        if SMTP_SSL:
            server = smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=20)
        else:
            server = smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20)
            if SMTP_STARTTLS:
                server.starttls()
        if SMTP_USER:
            server.login(SMTP_USER, SMTP_PASSWORD)
        server.send_message(msg)
        server.quit()
    except Exception as exc:  # never crash the request because of mail trouble
        sys.stderr.write("[mail] Failed to send to %s: %s\n" % (to, exc))


def send_email(conn, to, subject, text, html):
    if SMTP_HOST:
        threading.Thread(target=_smtp_send, args=(to, subject, text, html), daemon=True).start()
    else:
        # Development mode: no SMTP server configured. Keep the message in the local dev mailbox only.
        conn.execute("INSERT INTO outbox(to_email,subject,body,created_at) VALUES(?,?,?,?)",
                     (to, subject, text, now()))
        sys.stderr.write("[mail:dev] To: %s | %s  (open /dev/mailbox on this machine)\n" % (to, subject))


def issue_token(conn, user_id, purpose, ttl):
    conn.execute("DELETE FROM email_tokens WHERE user_id=? AND purpose=? AND used_at IS NULL", (user_id, purpose))
    token = new_token()
    conn.execute("INSERT INTO email_tokens(token_hash,user_id,purpose,created_at,expires_at) VALUES(?,?,?,?,?)",
                 (token_hash(token), user_id, purpose, now(), now() + ttl))
    return token


def send_verification(conn, user):
    token = issue_token(conn, user["id"], "verify", VERIFY_TTL)
    url = "%s/#/verify-email?token=%s" % (BASE_URL, token)
    text = ("Hi %s,\n\nWelcome to TaskPro! Please verify your email address by opening this link "
            "(valid for 24 hours):\n\n%s\n\nIf you did not create this account, ignore this message.\n") % (user["name"], url)
    html = email_html("Verify your email", "Hi %s, welcome to TaskPro! Confirm your email address to activate your account."
                      % user["name"], "Verify email", url, "This link is valid for 24 hours.")
    send_email(conn, user["email"], "Verify your TaskPro email", text, html)


def send_reset(conn, user):
    token = issue_token(conn, user["id"], "reset", RESET_TTL)
    url = "%s/#/reset-password?token=%s" % (BASE_URL, token)
    text = ("Hi %s,\n\nWe received a request to reset your TaskPro password. Open this link to choose a new "
            "password (valid for 30 minutes, one use only):\n\n%s\n\nIf you did not ask for this, you can ignore "
            "this message; your password will not change.\n") % (user["name"], url)
    html = email_html("Reset your password", "Hi %s, we received a request to reset your TaskPro password." % user["name"],
                      "Reset password", url, "This link is valid for 30 minutes and can be used once. "
                      "If you did not request it, ignore this email.")
    send_email(conn, user["email"], "Reset your TaskPro password", text, html)


# --------------------------------------------------------------------------
# Business logic: task states
# --------------------------------------------------------------------------
def public_user(row):
    return {
        "id": row["id"], "name": row["name"], "email": row["email"], "phone": row["phone"],
        "role": row["role"], "status": row["status"], "email_verified": bool(row["email_verified"]),
        "created_at": row["created_at"], "last_login": row["last_login"],
    }


def task_states(conn, user_id):
    """Authoritative, server-side status of every task for a user.

    Tasks must be completed strictly in order. A task is Completed only when
    an administrator approved a submission for it. The first task that is not
    completed is the user's current task (Available, or In Progress once
    started); everything after it is Locked.
    """
    tasks = conn.execute("SELECT id, number, title, description FROM tasks ORDER BY number").fetchall()
    approved = {}
    for r in conn.execute("SELECT task_id, reviewed_at FROM submissions WHERE user_id=? AND status='approved'", (user_id,)):
        approved[r["task_id"]] = r["reviewed_at"]
    started = set(r["task_id"] for r in conn.execute("SELECT task_id FROM task_starts WHERE user_id=?", (user_id,)))
    latest = {}
    for r in conn.execute("SELECT task_id, status, feedback FROM submissions WHERE user_id=? ORDER BY id", (user_id,)):
        latest[r["task_id"]] = r
    out = []
    current_assigned = False
    for t in tasks:
        d = {"id": t["id"], "number": t["number"], "title": t["title"], "description": t["description"],
             "review": None, "feedback": "", "completed_at": None}
        if t["id"] in approved:
            d["status"] = "completed"
            d["completed_at"] = approved[t["id"]]
        elif not current_assigned:
            current_assigned = True
            sub = latest.get(t["id"])
            d["status"] = "in_progress" if (t["id"] in started or sub is not None) else "available"
            if sub is not None and sub["status"] in ("pending", "rejected"):
                d["review"] = sub["status"]
                if sub["status"] == "rejected":
                    d["feedback"] = sub["feedback"]
        else:
            d["status"] = "locked"
        out.append(d)
    return out


def user_stats(states, in_review):
    total = len(states)
    completed = sum(1 for s in states if s["status"] == "completed")
    return {
        "total": total, "completed": completed, "pending": total - completed, "in_review": in_review,
        "progress": round(completed * 100.0 / total, 1) if total else 0,
    }


# --------------------------------------------------------------------------
# Request context and routing
# --------------------------------------------------------------------------
class Ctx(object):
    def __init__(self, handler, conn, query, body, ip):
        self.handler = handler
        self.conn = conn
        self.query = query
        self.body = body
        self.ip = ip
        self.user = None
        self.session_id = None
        self.out_headers = []

    def q(self, key, default=""):
        v = self.query.get(key)
        return v[0] if v else default

    def page(self, default=20, maximum=100):
        page = max(1, to_int(self.q("page", "1"), 1))
        per = min(maximum, max(1, to_int(self.q("per_page", str(default)), default)))
        return page, per, (page - 1) * per

    def set_session_cookie(self, token, max_age=None):
        parts = ["%s=%s" % (SESSION_COOKIE, token), "Path=/", "HttpOnly", "SameSite=Lax"]
        if max_age is not None:
            parts.append("Max-Age=%d" % max_age)
        if SECURE_COOKIES:
            parts.append("Secure")
        self.out_headers.append(("Set-Cookie", "; ".join(parts)))

    def clear_session_cookie(self):
        self.set_session_cookie("", 0)


def page_meta(total, page, per):
    return {"total": total, "page": page, "per_page": per, "pages": max(1, -(-total // per))}


ROUTES = []


def route(method, pattern, auth=None):
    def deco(fn):
        ROUTES.append((method, re.compile("^" + pattern + "$"), fn, auth))
        return fn
    return deco


def current_session(conn, cookie_header):
    if not cookie_header:
        return None
    try:
        jar = SimpleCookie()
        jar.load(cookie_header)
        morsel = jar.get(SESSION_COOKIE)
    except Exception:
        return None
    if not morsel or not morsel.value:
        return None
    row = conn.execute(
        "SELECT s.id AS sid, u.* FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token_hash=? AND s.expires_at>?", (token_hash(morsel.value), now())).fetchone()
    if row is None or row["status"] != "active":
        return None
    return row


# --------------------------------------------------------------------------
# API: configuration and authentication
# --------------------------------------------------------------------------
def is_loopback(ip):
    return ip in ("127.0.0.1", "::1", "::ffff:127.0.0.1") or ip.startswith("127.")


@route("GET", "/api/config")
def api_config(ctx):
    return {"app": "TaskPro", "dev_mailbox": (not SMTP_HOST) and is_loopback(ctx.ip)}


@route("POST", "/api/auth/register")
def api_register(ctx):
    b = ctx.body
    name = clean_line(b.get("name"))
    email = clean_line(b.get("email")).lower()
    phone = clean_line(b.get("phone"))
    password = b.get("password")
    confirm = b.get("confirm")
    errors = {}
    if name_error(name):
        errors["name"] = name_error(name)
    if not EMAIL_RE.match(email) or len(email) > 254:
        errors["email"] = "Enter a valid email address."
    if phone_error(phone):
        errors["phone"] = phone_error(phone)
    if password_error(password, email):
        errors["password"] = password_error(password, email)
    elif password != confirm:
        errors["confirm"] = "Passwords do not match."
    if errors:
        raise ApiError(422, "Please fix the highlighted fields.", fields=errors)

    check_rate(ctx.conn, "register:ip:" + ctx.ip, 20, 3600, 3600, "Too many sign-ups from this network.")
    pw_hash = hash_password(password)
    with transaction(ctx.conn):
        if ctx.conn.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            raise ApiError(409, "An account with this email already exists.",
                           fields={"email": "An account with this email already exists."})
        cur = ctx.conn.execute(
            "INSERT INTO users(name,email,phone,password_hash,role,status,email_verified,created_at) "
            "VALUES(?,?,?,?, 'user','active',?,?)", (name, email, phone, pw_hash, 0 if REQUIRE_EMAIL_VERIFY else 1, now()))
        user = ctx.conn.execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone()
        if REQUIRE_EMAIL_VERIFY:
            send_verification(ctx.conn, user)
        log_activity(ctx.conn, user["id"], name, "register", "New account created", ctx.ip)
    if REQUIRE_EMAIL_VERIFY:
        return 201, {"ok": True, "message": "Registration successful! We sent a verification link to your email. Verify it, then log in."}
    return 201, {"ok": True, "message": "Registration successful! You can now log in."}


@route("POST", "/api/auth/verify-email")
def api_verify_email(ctx):
    token = ctx.body.get("token")
    if not isinstance(token, str) or not token or len(token) > 200:
        raise ApiError(400, "This verification link is invalid or has expired.", code="invalid_token")
    with transaction(ctx.conn):
        row = ctx.conn.execute("SELECT * FROM email_tokens WHERE token_hash=? AND purpose='verify'",
                               (token_hash(token),)).fetchone()
        if row is None:
            raise ApiError(400, "This verification link is invalid or has expired.", code="invalid_token")
        user = ctx.conn.execute("SELECT * FROM users WHERE id=?", (row["user_id"],)).fetchone()
        if row["used_at"]:
            if user and user["email_verified"]:
                return {"ok": True, "message": "Your email is already verified. You can log in."}
            raise ApiError(400, "This verification link is invalid or has expired.", code="invalid_token")
        if row["expires_at"] < now():
            raise ApiError(400, "This verification link has expired. Request a new one from the login page.",
                           code="expired_token")
        ctx.conn.execute("UPDATE email_tokens SET used_at=? WHERE id=?", (now(), row["id"]))
        ctx.conn.execute("UPDATE users SET email_verified=1 WHERE id=?", (row["user_id"],))
        log_activity(ctx.conn, user["id"], user["name"], "verify_email", "Email address verified", ctx.ip)
    return {"ok": True, "message": "Email verified successfully. You can now log in."}


@route("POST", "/api/auth/resend-verification")
def api_resend_verification(ctx):
    email = clean_line(ctx.body.get("email")).lower()
    generic = {"ok": True, "message": "If that account exists and is not verified yet, we sent a new verification email."}
    if not EMAIL_RE.match(email):
        raise ApiError(422, "Enter a valid email address.", fields={"email": "Enter a valid email address."})
    check_rate(ctx.conn, "resend:ip:" + ctx.ip, 10, 3600, 3600, "Too many requests.")
    check_rate(ctx.conn, "resend:email:" + email, 3, 3600, 3600, "Too many requests for this email.")
    with transaction(ctx.conn):
        user = ctx.conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if user and not user["email_verified"] and user["status"] == "active":
            send_verification(ctx.conn, user)
    return generic


@route("POST", "/api/auth/login")
def api_login(ctx):
    email = clean_line(ctx.body.get("email")).lower()
    password = ctx.body.get("password")
    remember = bool(ctx.body.get("remember"))
    if not EMAIL_RE.match(email) or not isinstance(password, str) or not password or len(password) > 128:
        raise ApiError(422, "Enter your email and password.",
                       fields={"email": "" if EMAIL_RE.match(email) else "Enter a valid email address.",
                               "password": "" if password else "Password is required."})
    email_key, ip_key = "login:email:" + email, "login:ip:" + ctx.ip
    for key in (email_key, ip_key):
        left = rl_locked_for(ctx.conn, key)
        if left:
            raise ApiError(429, "Too many failed attempts. Try again in %d minute(s)." % max(1, (left + 59) // 60),
                           code="rate_limited")

    user = ctx.conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    ok = verify_password(password, user["password_hash"] if user else DUMMY_HASH)
    if not user or not ok:
        with transaction(ctx.conn):
            rl_hit(ctx.conn, email_key, 5, 900, 900)
            rl_hit(ctx.conn, ip_key, 40, 900, 900)
            log_activity(ctx.conn, user["id"] if user else None, user["name"] if user else "", "login_failed",
                         "Failed login for %s" % email[:80], ctx.ip)
        raise ApiError(401, "Invalid email or password.", code="bad_credentials")
    if user["status"] != "active":
        raise ApiError(403, "This account has been suspended. Please contact the administrator.", code="suspended")
    if not user["email_verified"]:
        raise ApiError(403, "Please verify your email address before logging in.", code="unverified")

    ttl = REMEMBER_TTL if remember else SESSION_TTL
    token = new_token()
    with transaction(ctx.conn):
        t = now()
        ctx.conn.execute("DELETE FROM sessions WHERE expires_at<?", (t,))
        ctx.conn.execute("DELETE FROM email_tokens WHERE expires_at<?", (t - 86400,))
        ctx.conn.execute("DELETE FROM rate_limits WHERE locked_until<? AND window_start<?", (t, t - 86400))
        ctx.conn.execute("INSERT INTO sessions(token_hash,user_id,created_at,expires_at,ip,user_agent) VALUES(?,?,?,?,?,?)",
                         (token_hash(token), user["id"], t, t + ttl, ctx.ip,
                          (ctx.handler.headers.get("User-Agent") or "")[:200]))
        ctx.conn.execute("UPDATE users SET last_login=? WHERE id=?", (t, user["id"]))
        rl_clear(ctx.conn, email_key)
        log_activity(ctx.conn, user["id"], user["name"], "login", "Logged in", ctx.ip)
    ctx.set_session_cookie(token, ttl if remember else None)
    fresh = ctx.conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    return {"ok": True, "user": public_user(fresh), "redirect": "/admin" if user["role"] == "admin" else "/dashboard"}


@route("POST", "/api/auth/logout")
def api_logout(ctx):
    if ctx.user is not None:
        with transaction(ctx.conn):
            ctx.conn.execute("DELETE FROM sessions WHERE id=?", (ctx.session_id,))
            log_activity(ctx.conn, ctx.user["id"], ctx.user["name"], "logout", "Logged out", ctx.ip)
    ctx.clear_session_cookie()
    return {"ok": True}


@route("GET", "/api/auth/me")
def api_me(ctx):
    return {"user": public_user(ctx.user) if ctx.user is not None else None}


@route("POST", "/api/auth/forgot")
def api_forgot(ctx):
    email = clean_line(ctx.body.get("email")).lower()
    if not EMAIL_RE.match(email):
        raise ApiError(422, "Enter a valid email address.", fields={"email": "Enter a valid email address."})
    check_rate(ctx.conn, "forgot:ip:" + ctx.ip, 10, 3600, 3600, "Too many reset requests.")
    check_rate(ctx.conn, "forgot:email:" + email, 3, 3600, 3600, "Too many reset requests for this email.")
    with transaction(ctx.conn):
        user = ctx.conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if user and user["status"] == "active":
            send_reset(ctx.conn, user)
            log_activity(ctx.conn, user["id"], user["name"], "password_reset_request", "Password reset link requested", ctx.ip)
    return {"ok": True, "message": "If an account exists for that email, a password reset link has been sent. "
                                   "It is valid for 30 minutes."}


def _reset_token_row(conn, token):
    if not isinstance(token, str) or not token or len(token) > 200:
        return None
    row = conn.execute("SELECT * FROM email_tokens WHERE token_hash=? AND purpose='reset' AND used_at IS NULL AND expires_at>?",
                       (token_hash(token), now())).fetchone()
    return row


@route("POST", "/api/auth/reset-check")
def api_reset_check(ctx):
    if _reset_token_row(ctx.conn, ctx.body.get("token")) is None:
        raise ApiError(400, "This password reset link is invalid or has expired.", code="invalid_token")
    return {"ok": True}


@route("POST", "/api/auth/reset")
def api_reset(ctx):
    token = ctx.body.get("token")
    password = ctx.body.get("password")
    confirm = ctx.body.get("confirm")
    errors = {}
    if password_error(password):
        errors["password"] = password_error(password)
    elif password != confirm:
        errors["confirm"] = "Passwords do not match."
    if errors:
        raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
    pw_hash = hash_password(password)
    with transaction(ctx.conn):
        row = _reset_token_row(ctx.conn, token)
        if row is None:
            raise ApiError(400, "This password reset link is invalid or has expired.", code="invalid_token")
        user = ctx.conn.execute("SELECT * FROM users WHERE id=?", (row["user_id"],)).fetchone()
        if user is None or user["status"] != "active":
            raise ApiError(400, "This password reset link is invalid or has expired.", code="invalid_token")
        ctx.conn.execute("UPDATE email_tokens SET used_at=? WHERE id=?", (now(), row["id"]))
        ctx.conn.execute("UPDATE users SET password_hash=?, email_verified=1 WHERE id=?", (pw_hash, user["id"]))
        ctx.conn.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
        rl_clear(ctx.conn, "login:email:" + user["email"])
        log_activity(ctx.conn, user["id"], user["name"], "password_reset", "Password reset via email link", ctx.ip)
    return {"ok": True, "message": "Your password has been updated. You can now log in with your new password."}


# --------------------------------------------------------------------------
# API: user dashboard, tasks, profile
# --------------------------------------------------------------------------
def _in_review(conn, uid):
    return conn.execute("SELECT COUNT(*) FROM submissions WHERE user_id=? AND status='pending'", (uid,)).fetchone()[0]


@route("GET", "/api/dashboard", auth="user")
def api_dashboard(ctx):
    uid = ctx.user["id"]
    states = task_states(ctx.conn, uid)
    stats = user_stats(states, _in_review(ctx.conn, uid))
    current = next((s for s in states if s["status"] in ("available", "in_progress")), None)
    recent = sorted([s for s in states if s["status"] == "completed"],
                    key=lambda s: (s["completed_at"] or 0, s["number"]), reverse=True)[:5]
    return {
        "user": public_user(ctx.user), "stats": stats,
        "current": current,
        "recent": [{"id": s["id"], "number": s["number"], "title": s["title"], "completed_at": s["completed_at"]} for s in recent],
        "map": [{"id": s["id"], "number": s["number"], "status": s["status"]} for s in states],
    }


@route("GET", "/api/tasks", auth="user")
def api_tasks(ctx):
    states = task_states(ctx.conn, ctx.user["id"])
    counts = {"all": len(states)}
    for s in states:
        counts[s["status"]] = counts.get(s["status"], 0) + 1
    return {"tasks": states, "counts": counts}


def _find_state(states, tid):
    for i, s in enumerate(states):
        if s["id"] == tid:
            return i, s
    return None, None


@route("GET", r"/api/tasks/(?P<tid>\d+)", auth="user")
def api_task_detail(ctx, tid):
    tid = int(tid)
    states = task_states(ctx.conn, ctx.user["id"])
    idx, state = _find_state(states, tid)
    if state is None:
        raise ApiError(404, "Task not found.", code="not_found")
    if state["status"] == "locked":
        raise ApiError(403, "Task %d is locked. Complete and get approval for the earlier tasks first." % state["number"],
                       code="locked", extra={"task": {"id": state["id"], "number": state["number"], "title": state["title"]}})
    t = ctx.conn.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
    subs = ctx.conn.execute(
        "SELECT id,status,content,link,feedback,submitted_at,reviewed_at FROM submissions "
        "WHERE user_id=? AND task_id=? ORDER BY id DESC", (ctx.user["id"], tid)).fetchall()
    prev_id = states[idx - 1]["id"] if idx > 0 else None
    nxt = states[idx + 1] if idx + 1 < len(states) else None
    next_id = nxt["id"] if nxt is not None and nxt["status"] != "locked" else None
    return {
        "task": {"id": t["id"], "number": t["number"], "title": t["title"], "description": t["description"],
                 "instructions": [x for x in t["instructions"].split("\n") if x],
                 "requirements": [x for x in t["requirements"].split("\n") if x], "min_chars": t["min_chars"]},
        "status": state["status"], "review": state["review"], "feedback": state["feedback"],
        "submissions": [dict(s) for s in subs], "prev_id": prev_id, "next_id": next_id,
    }


@route("POST", r"/api/tasks/(?P<tid>\d+)/start", auth="user")
def api_task_start(ctx, tid):
    tid = int(tid)
    with transaction(ctx.conn):
        states = task_states(ctx.conn, ctx.user["id"])
        _, state = _find_state(states, tid)
        if state is None:
            raise ApiError(404, "Task not found.", code="not_found")
        if state["status"] == "locked":
            raise ApiError(403, "This task is locked. Finish the previous tasks first.", code="locked")
        if state["status"] == "completed":
            raise ApiError(409, "You have already completed this task.", code="completed")
        if state["status"] == "available":
            ctx.conn.execute("INSERT OR IGNORE INTO task_starts(user_id,task_id,started_at) VALUES(?,?,?)",
                             (ctx.user["id"], tid, now()))
            log_activity(ctx.conn, ctx.user["id"], ctx.user["name"], "task_start", "Started Task %d" % state["number"], ctx.ip)
    return {"ok": True, "status": "in_progress", "message": "Task started. Good luck!"}


@route("POST", r"/api/tasks/(?P<tid>\d+)/submit", auth="user")
def api_task_submit(ctx, tid):
    tid = int(tid)
    content = clean_text(ctx.body.get("content"))
    link = clean_line(ctx.body.get("link"))
    task = ctx.conn.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
    if task is None:
        raise ApiError(404, "Task not found.", code="not_found")
    with transaction(ctx.conn):
        # Authorization / state checks come first, content validation after.
        states = task_states(ctx.conn, ctx.user["id"])
        _, state = _find_state(states, tid)
        if state is None:
            raise ApiError(404, "Task not found.", code="not_found")
        if state["status"] == "locked":
            raise ApiError(403, "This task is locked. Finish the previous tasks first.", code="locked")
        if state["status"] == "completed":
            raise ApiError(409, "You have already completed this task.", code="completed")
        if state["status"] == "available":
            raise ApiError(409, "Start the task before submitting it.", code="not_started")
        if state["review"] == "pending":
            raise ApiError(409, "Your previous submission is still waiting for review.", code="pending_review")
        errors = {}
        if len(content) < task["min_chars"]:
            errors["content"] = "Your answer must be at least %d characters (currently %d)." % (task["min_chars"], len(content))
        elif len(content) > 5000:
            errors["content"] = "Your answer must be at most 5000 characters."
        elif len(re.findall(r"\w+", content)) < 5:
            errors["content"] = "Please write a meaningful answer of at least 5 words."
        elif len(set(content.lower().replace(" ", ""))) < 6:
            errors["content"] = "Your answer looks like filler text. Please describe your actual work."
        if link and (len(link) > 500 or not LINK_RE.match(link)):
            errors["link"] = "Enter a valid link starting with http:// or https:// (max 500 characters)."
        if errors:
            raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
        dup = ctx.conn.execute("SELECT 1 FROM submissions WHERE user_id=? AND content=?", (ctx.user["id"], content)).fetchone()
        if dup:
            raise ApiError(422, "This answer is identical to one of your earlier submissions. Please write a new answer for this task.",
                           fields={"content": "Identical to an earlier submission. Write something new for this task."})
        ctx.conn.execute("INSERT INTO submissions(user_id,task_id,content,link,status,submitted_at) VALUES(?,?,?,?, 'pending', ?)",
                         (ctx.user["id"], tid, content, link, now()))
        log_activity(ctx.conn, ctx.user["id"], ctx.user["name"], "task_submit", "Submitted Task %d" % state["number"], ctx.ip)
    return 201, {"ok": True, "message": "Submission received. An administrator will review it soon."}


def _completed_list(states):
    done = [s for s in states if s["status"] == "completed"]
    return [{"id": s["id"], "number": s["number"], "title": s["title"], "completed_at": s["completed_at"]} for s in done]


@route("GET", "/api/profile", auth="user")
def api_profile(ctx):
    uid = ctx.user["id"]
    states = task_states(ctx.conn, uid)
    return {"user": public_user(ctx.user), "stats": user_stats(states, _in_review(ctx.conn, uid)),
            "completed": _completed_list(states)}


@route("PUT", "/api/profile", auth="user")
def api_profile_update(ctx):
    name = clean_line(ctx.body.get("name"))
    phone = clean_line(ctx.body.get("phone", ctx.user["phone"]))
    errors = {}
    if name_error(name):
        errors["name"] = name_error(name)
    if phone_error(phone, required=(ctx.user["role"] == "user")):
        errors["phone"] = phone_error(phone, required=(ctx.user["role"] == "user"))
    if errors:
        raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
    with transaction(ctx.conn):
        ctx.conn.execute("UPDATE users SET name=?, phone=? WHERE id=?", (name, phone, ctx.user["id"]))
        log_activity(ctx.conn, ctx.user["id"], name, "profile_update", "Updated profile details", ctx.ip)
    fresh = ctx.conn.execute("SELECT * FROM users WHERE id=?", (ctx.user["id"],)).fetchone()
    return {"ok": True, "message": "Profile updated.", "user": public_user(fresh)}


@route("POST", "/api/profile/password", auth="user")
def api_change_password(ctx):
    current = ctx.body.get("current")
    new = ctx.body.get("password")
    confirm = ctx.body.get("confirm")
    key = "pwchange:" + str(ctx.user["id"])
    left = rl_locked_for(ctx.conn, key)
    if left:
        raise ApiError(429, "Too many failed attempts. Try again in %d minute(s)." % max(1, (left + 59) // 60), code="rate_limited")
    errors = {}
    if not isinstance(current, str) or not current:
        errors["current"] = "Enter your current password."
    if password_error(new, ctx.user["email"]):
        errors["password"] = password_error(new, ctx.user["email"])
    elif new != confirm:
        errors["confirm"] = "Passwords do not match."
    elif new == current:
        errors["password"] = "New password must be different from the current one."
    if errors:
        raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
    if not verify_password(current, ctx.user["password_hash"]):
        with transaction(ctx.conn):
            rl_hit(ctx.conn, key, 5, 900, 900)
        raise ApiError(422, "Your current password is incorrect.", fields={"current": "Current password is incorrect."})
    pw_hash = hash_password(new)
    with transaction(ctx.conn):
        ctx.conn.execute("UPDATE users SET password_hash=? WHERE id=?", (pw_hash, ctx.user["id"]))
        ctx.conn.execute("DELETE FROM sessions WHERE user_id=? AND id<>?", (ctx.user["id"], ctx.session_id))
        rl_clear(ctx.conn, key)
        log_activity(ctx.conn, ctx.user["id"], ctx.user["name"], "password_change", "Changed password", ctx.ip)
    return {"ok": True, "message": "Password changed. Other devices have been signed out."}


# --------------------------------------------------------------------------
# API: administration
# --------------------------------------------------------------------------
@route("GET", "/api/admin/stats", auth="admin")
def api_admin_stats(ctx):
    c = ctx.conn
    one = lambda sql, *a: c.execute(sql, a).fetchone()[0]
    t = now()
    stats = {
        "users": one("SELECT COUNT(*) FROM users WHERE role='user'"),
        "verified": one("SELECT COUNT(*) FROM users WHERE role='user' AND email_verified=1"),
        "suspended": one("SELECT COUNT(*) FROM users WHERE role='user' AND status='suspended'"),
        "new_7d": one("SELECT COUNT(*) FROM users WHERE role='user' AND created_at>?", t - 7 * 86400),
        "active_24h": one("SELECT COUNT(*) FROM users WHERE role='user' AND last_login>?", t - 86400),
        "tasks": one("SELECT COUNT(*) FROM tasks"),
        "pending": one("SELECT COUNT(*) FROM submissions WHERE status='pending'"),
        "approved": one("SELECT COUNT(*) FROM submissions WHERE status='approved'"),
        "rejected": one("SELECT COUNT(*) FROM submissions WHERE status='rejected'"),
        "submissions": one("SELECT COUNT(*) FROM submissions"),
    }
    days = []
    start_day = t - 13 * 86400
    for i in range(14):
        days.append(time.strftime("%Y-%m-%d", time.gmtime(start_day + i * 86400)))
    since = start_day - (start_day % 86400)

    def series(sql):
        got = dict((r[0], r[1]) for r in c.execute(sql, (since,)))
        return [got.get(d, 0) for d in days]

    chart = {
        "days": days,
        "signups": series("SELECT strftime('%Y-%m-%d', created_at,'unixepoch') d, COUNT(*) FROM users "
                          "WHERE role='user' AND created_at>=? GROUP BY d"),
        "submissions": series("SELECT strftime('%Y-%m-%d', submitted_at,'unixepoch') d, COUNT(*) FROM submissions "
                              "WHERE submitted_at>=? GROUP BY d"),
        "approvals": series("SELECT strftime('%Y-%m-%d', reviewed_at,'unixepoch') d, COUNT(*) FROM submissions "
                            "WHERE status='approved' AND reviewed_at>=? GROUP BY d"),
    }
    top = c.execute(
        "SELECT u.id, u.name, COUNT(s.id) AS completed FROM users u JOIN submissions s "
        "ON s.user_id=u.id AND s.status='approved' WHERE u.role='user' GROUP BY u.id "
        "ORDER BY completed DESC, MAX(s.reviewed_at) ASC LIMIT 5").fetchall()
    pending = c.execute(
        "SELECT s.id, s.submitted_at, u.name AS user_name, t.number AS task_number, t.title AS task_title "
        "FROM submissions s JOIN users u ON u.id=s.user_id JOIN tasks t ON t.id=s.task_id "
        "WHERE s.status='pending' ORDER BY s.submitted_at ASC LIMIT 5").fetchall()
    recent = c.execute(
        "SELECT a.id, a.action, a.detail, a.actor_name, a.created_at FROM activity a ORDER BY a.id DESC LIMIT 8").fetchall()
    return {"stats": stats, "chart": chart, "top": [dict(r) for r in top], "pending": [dict(r) for r in pending],
            "recent": [dict(r) for r in recent],
            "earn": earn_summary(c)}


@route("GET", "/api/admin/users", auth="admin")
def api_admin_users(ctx):
    page, per, offset = ctx.page(15)
    q = clean_line(ctx.q("q"))[:80]
    status = ctx.q("status", "all")
    where, args = ["1=1"], []
    if q:
        where.append("(u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.phone LIKE ? ESCAPE '\\')")
        args += [like_pattern(q)] * 3
    if status == "active":
        where.append("u.status='active' AND u.email_verified=1")
    elif status == "suspended":
        where.append("u.status='suspended'")
    elif status == "unverified":
        where.append("u.email_verified=0")
    elif status == "admin":
        where.append("u.role='admin'")
    cond = " AND ".join(where)
    total = ctx.conn.execute("SELECT COUNT(*) FROM users u WHERE " + cond, args).fetchone()[0]
    rows = ctx.conn.execute(
        "SELECT u.id,u.name,u.email,u.phone,u.role,u.status,u.email_verified,u.created_at,u.last_login,"
        "(SELECT COUNT(*) FROM submissions s WHERE s.user_id=u.id AND s.status='approved') AS completed "
        "FROM users u WHERE " + cond + " ORDER BY u.id DESC LIMIT ? OFFSET ?", args + [per, offset]).fetchall()
    total_tasks = ctx.conn.execute("SELECT COUNT(*) FROM tasks").fetchone()[0]
    items = []
    for r in rows:
        d = dict(r)
        d["email_verified"] = bool(d["email_verified"])
        d["progress"] = round(d["completed"] * 100.0 / total_tasks, 1) if total_tasks else 0
        items.append(d)
    return {"items": items, "total_tasks": total_tasks, **page_meta(total, page, per)}


@route("GET", r"/api/admin/users/(?P<uid>\d+)", auth="admin")
def api_admin_user_detail(ctx, uid):
    user = ctx.conn.execute("SELECT * FROM users WHERE id=?", (int(uid),)).fetchone()
    if user is None:
        raise ApiError(404, "User not found.", code="not_found")
    states = task_states(ctx.conn, user["id"])
    stats = user_stats(states, _in_review(ctx.conn, user["id"]))
    current = next((s for s in states if s["status"] in ("available", "in_progress")), None)
    subs = ctx.conn.execute(
        "SELECT s.id,s.status,s.submitted_at,s.reviewed_at,s.link,substr(s.content,1,200) AS snippet,"
        "t.number AS task_number,t.title AS task_title FROM submissions s JOIN tasks t ON t.id=s.task_id "
        "WHERE s.user_id=? ORDER BY s.id DESC LIMIT 50", (user["id"],)).fetchall()
    acts = ctx.conn.execute(
        "SELECT id,action,detail,actor_name,ip,created_at FROM activity WHERE user_id=? ORDER BY id DESC LIMIT 15",
        (user["id"],)).fetchall()
    return {"user": public_user(user), "stats": stats,
            "current": ({"number": current["number"], "title": current["title"], "status": current["status"]} if current else None),
            "submissions": [dict(s) for s in subs], "activity": [dict(a) for a in acts]}


@route("POST", r"/api/admin/users/(?P<uid>\d+)/action", auth="admin")
def api_admin_user_action(ctx, uid):
    uid = int(uid)
    action = ctx.body.get("action")
    if action not in ("suspend", "activate", "verify_email", "reset_progress", "delete"):
        raise ApiError(400, "Unknown action.")
    with transaction(ctx.conn):
        target = ctx.conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if target is None:
            raise ApiError(404, "User not found.", code="not_found")
        if target["id"] == ctx.user["id"]:
            raise ApiError(400, "You cannot perform this action on your own account.")
        if target["role"] == "admin":
            raise ApiError(403, "Administrator accounts cannot be changed from the panel.")
        who, msg = ctx.user["name"], ""
        if action == "suspend":
            ctx.conn.execute("UPDATE users SET status='suspended' WHERE id=?", (uid,))
            ctx.conn.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            msg = "%s was suspended." % target["name"]
            log_activity(ctx.conn, uid, who, "user_suspended", "Suspended %s" % target["name"], ctx.ip)
        elif action == "activate":
            ctx.conn.execute("UPDATE users SET status='active' WHERE id=?", (uid,))
            msg = "%s was re-activated." % target["name"]
            log_activity(ctx.conn, uid, who, "user_activated", "Re-activated %s" % target["name"], ctx.ip)
        elif action == "verify_email":
            ctx.conn.execute("UPDATE users SET email_verified=1 WHERE id=?", (uid,))
            msg = "Email of %s marked as verified." % target["name"]
            log_activity(ctx.conn, uid, who, "user_verified", "Verified email of %s" % target["name"], ctx.ip)
        elif action == "reset_progress":
            ctx.conn.execute("DELETE FROM submissions WHERE user_id=?", (uid,))
            ctx.conn.execute("DELETE FROM task_starts WHERE user_id=?", (uid,))
            msg = "Progress of %s was reset to Task 1." % target["name"]
            log_activity(ctx.conn, uid, who, "user_progress_reset", "Reset progress of %s" % target["name"], ctx.ip)
        elif action == "delete":
            log_activity(ctx.conn, None, who, "user_deleted", "Deleted account of %s (%s)" % (target["name"], target["email"]), ctx.ip)
            ctx.conn.execute("DELETE FROM users WHERE id=?", (uid,))
            return {"ok": True, "deleted": True, "message": "Account of %s was deleted." % target["name"]}
    fresh = ctx.conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    return {"ok": True, "message": msg, "user": public_user(fresh)}


def _task_payload(ctx, existing_id=None):
    b = ctx.body
    errors = {}
    title = clean_line(b.get("title"))
    description = clean_text(b.get("description"))
    min_chars = to_int(b.get("min_chars"), 60)
    number = to_int(b.get("number"), None) if b.get("number") not in (None, "") else None
    if not 3 <= len(title) <= 120:
        errors["title"] = "Title must be between 3 and 120 characters."
    if not 10 <= len(description) <= 1000:
        errors["description"] = "Description must be between 10 and 1000 characters."
    instructions, requirements = [], []
    try:
        instructions = split_lines(b.get("instructions"))
        if not instructions:
            errors["instructions"] = "Add at least one instruction line."
    except ValueError as exc:
        errors["instructions"] = str(exc)
    try:
        requirements = split_lines(b.get("requirements"), max_items=20)
        if not requirements:
            errors["requirements"] = "Add at least one requirement line."
    except ValueError as exc:
        errors["requirements"] = str(exc)
    if min_chars is None or not 10 <= min_chars <= 2000:
        errors["min_chars"] = "Minimum answer length must be between 10 and 2000 characters."
    if number is not None and not 1 <= number <= 9999:
        errors["number"] = "Task number must be between 1 and 9999."
    if errors:
        raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
    return title, description, "\n".join(instructions), "\n".join(requirements), min_chars, number


@route("GET", "/api/admin/tasks", auth="admin")
def api_admin_tasks(ctx):
    page, per, offset = ctx.page(20)
    q = clean_line(ctx.q("q"))[:80]
    where, args = "1=1", []
    if q:
        if q.isdigit():
            where, args = "(t.number=? OR t.title LIKE ? ESCAPE '\\')", [int(q), like_pattern(q)]
        else:
            where, args = "(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')", [like_pattern(q)] * 2
    total = ctx.conn.execute("SELECT COUNT(*) FROM tasks t WHERE " + where, args).fetchone()[0]
    rows = ctx.conn.execute(
        "SELECT t.*, (SELECT COUNT(*) FROM submissions s WHERE s.task_id=t.id AND s.status='approved') AS completions,"
        "(SELECT COUNT(*) FROM submissions s WHERE s.task_id=t.id AND s.status='pending') AS pending "
        "FROM tasks t WHERE " + where + " ORDER BY t.number LIMIT ? OFFSET ?", args + [per, offset]).fetchall()
    items = []
    for r in rows:
        items.append({"id": r["id"], "number": r["number"], "title": r["title"], "description": r["description"],
                      "instructions": [x for x in r["instructions"].split("\n") if x],
                      "requirements": [x for x in r["requirements"].split("\n") if x],
                      "min_chars": r["min_chars"], "completions": r["completions"], "pending": r["pending"]})
    return {"items": items, **page_meta(total, page, per)}


@route("POST", "/api/admin/tasks", auth="admin")
def api_admin_task_create(ctx):
    title, description, instructions, requirements, min_chars, number = _task_payload(ctx)
    with transaction(ctx.conn):
        if number is None:
            number = (ctx.conn.execute("SELECT MAX(number) FROM tasks").fetchone()[0] or 0) + 1
        elif ctx.conn.execute("SELECT 1 FROM tasks WHERE number=?", (number,)).fetchone():
            raise ApiError(409, "Task number %d already exists." % number,
                           fields={"number": "Task number %d is already used." % number})
        t = now()
        cur = ctx.conn.execute(
            "INSERT INTO tasks(number,title,description,instructions,requirements,min_chars,created_at,updated_at) "
            "VALUES(?,?,?,?,?,?,?,?)", (number, title, description, instructions, requirements, min_chars, t, t))
        log_activity(ctx.conn, None, ctx.user["name"], "task_created", "Created Task %d: %s" % (number, title), ctx.ip)
    return 201, {"ok": True, "id": cur.lastrowid, "number": number, "message": "Task %d created." % number}


@route("PUT", r"/api/admin/tasks/(?P<tid>\d+)", auth="admin")
def api_admin_task_update(ctx, tid):
    tid = int(tid)
    title, description, instructions, requirements, min_chars, number = _task_payload(ctx, tid)
    with transaction(ctx.conn):
        cur_row = ctx.conn.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
        if cur_row is None:
            raise ApiError(404, "Task not found.", code="not_found")
        if number is None:
            number = cur_row["number"]
        if ctx.conn.execute("SELECT 1 FROM tasks WHERE number=? AND id<>?", (number, tid)).fetchone():
            raise ApiError(409, "Task number %d already exists." % number,
                           fields={"number": "Task number %d is already used." % number})
        ctx.conn.execute("UPDATE tasks SET number=?,title=?,description=?,instructions=?,requirements=?,min_chars=?,updated_at=? WHERE id=?",
                         (number, title, description, instructions, requirements, min_chars, now(), tid))
        log_activity(ctx.conn, None, ctx.user["name"], "task_updated", "Edited Task %d: %s" % (number, title), ctx.ip)
    return {"ok": True, "message": "Task %d updated." % number}


@route("DELETE", r"/api/admin/tasks/(?P<tid>\d+)", auth="admin")
def api_admin_task_delete(ctx, tid):
    tid = int(tid)
    with transaction(ctx.conn):
        row = ctx.conn.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
        if row is None:
            raise ApiError(404, "Task not found.", code="not_found")
        ctx.conn.execute("DELETE FROM tasks WHERE id=?", (tid,))
        log_activity(ctx.conn, None, ctx.user["name"], "task_deleted", "Deleted Task %d: %s" % (row["number"], row["title"]), ctx.ip)
    return {"ok": True, "message": "Task %d deleted." % row["number"]}


@route("GET", "/api/admin/submissions", auth="admin")
def api_admin_submissions(ctx):
    page, per, offset = ctx.page(15)
    status = ctx.q("status", "pending")
    q = clean_line(ctx.q("q"))[:80]
    where, args = ["1=1"], []
    if status in ("pending", "approved", "rejected"):
        where.append("s.status=?")
        args.append(status)
    if q:
        clause = "(u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR t.title LIKE ? ESCAPE '\\'"
        args += [like_pattern(q)] * 3
        if q.isdigit():
            clause += " OR t.number=?"
            args.append(int(q))
        where.append(clause + ")")
    cond = " AND ".join(where)
    base = "FROM submissions s JOIN users u ON u.id=s.user_id JOIN tasks t ON t.id=s.task_id WHERE " + cond
    total = ctx.conn.execute("SELECT COUNT(*) " + base, args).fetchone()[0]
    order = "s.submitted_at ASC, s.id ASC" if status == "pending" else "s.id DESC"
    rows = ctx.conn.execute(
        "SELECT s.id,s.status,s.submitted_at,s.reviewed_at,s.link,substr(s.content,1,160) AS snippet,"
        "u.id AS user_id,u.name AS user_name,u.email AS user_email,t.id AS task_id,t.number AS task_number,"
        "t.title AS task_title " + base + " ORDER BY " + order + " LIMIT ? OFFSET ?", args + [per, offset]).fetchall()
    counts = dict((r[0], r[1]) for r in ctx.conn.execute("SELECT status, COUNT(*) FROM submissions GROUP BY status"))
    counts = {"pending": counts.get("pending", 0), "approved": counts.get("approved", 0),
              "rejected": counts.get("rejected", 0)}
    counts["all"] = sum(counts.values())
    return {"items": [dict(r) for r in rows], "counts": counts, **page_meta(total, page, per)}


@route("GET", r"/api/admin/submissions/(?P<sid>\d+)", auth="admin")
def api_admin_submission_detail(ctx, sid):
    r = ctx.conn.execute(
        "SELECT s.*, u.name AS user_name, u.email AS user_email, t.number AS task_number, t.title AS task_title, "
        "t.min_chars AS min_chars, t.description AS task_description, rv.name AS reviewer_name "
        "FROM submissions s JOIN users u ON u.id=s.user_id JOIN tasks t ON t.id=s.task_id "
        "LEFT JOIN users rv ON rv.id=s.reviewed_by WHERE s.id=?", (int(sid),)).fetchone()
    if r is None:
        raise ApiError(404, "Submission not found.", code="not_found")
    return {"submission": dict(r)}


@route("POST", r"/api/admin/submissions/(?P<sid>\d+)/review", auth="admin")
def api_admin_review(ctx, sid):
    decision = ctx.body.get("decision")
    feedback = clean_text(ctx.body.get("feedback"))[:1000]
    if decision not in ("approve", "reject"):
        raise ApiError(400, "Decision must be approve or reject.")
    if decision == "reject" and len(feedback) < 3:
        raise ApiError(422, "Please explain why the submission is rejected.",
                       fields={"feedback": "Feedback is required when rejecting."})
    new_status = "approved" if decision == "approve" else "rejected"
    try:
        with transaction(ctx.conn):
            s = ctx.conn.execute(
                "SELECT s.*, u.name AS user_name, t.number AS task_number FROM submissions s "
                "JOIN users u ON u.id=s.user_id JOIN tasks t ON t.id=s.task_id WHERE s.id=?", (int(sid),)).fetchone()
            if s is None:
                raise ApiError(404, "Submission not found.", code="not_found")
            if s["status"] != "pending":
                raise ApiError(409, "This submission has already been reviewed.", code="already_reviewed")
            ctx.conn.execute("UPDATE submissions SET status=?, feedback=?, reviewed_at=?, reviewed_by=? WHERE id=? AND status='pending'",
                             (new_status, feedback, now(), ctx.user["id"], s["id"]))
            log_activity(ctx.conn, s["user_id"], ctx.user["name"], "submission_" + new_status,
                         "%s Task %d for %s" % ("Approved" if decision == "approve" else "Rejected", s["task_number"], s["user_name"]), ctx.ip)
    except sqlite3.IntegrityError:
        raise ApiError(409, "This task was already approved for this user.", code="already_reviewed")
    if decision == "approve":
        message = "Approved. Task %d is complete and the next task is unlocked for the user." % s["task_number"]
    else:
        message = "Submission rejected. The user can read your feedback and resubmit."
    return {"ok": True, "message": message}


@route("GET", "/api/admin/activity", auth="admin")
def api_admin_activity(ctx):
    page, per, offset = ctx.page(25, 100)
    total = ctx.conn.execute("SELECT COUNT(*) FROM activity").fetchone()[0]
    rows = ctx.conn.execute(
        "SELECT a.id,a.action,a.detail,a.actor_name,a.ip,a.created_at,u.name AS user_name FROM activity a "
        "LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT ? OFFSET ?", (per, offset)).fetchall()
    return {"items": [dict(r) for r in rows], **page_meta(total, page, per)}


# --------------------------------------------------------------------------
# Sponsored earn tasks, wallet and withdrawals
# --------------------------------------------------------------------------
# Money is stored as whole rupees (integers). The sponsor pays the platform
# `sponsor_pays`; the user gets `reward`; the difference is the platform's
# margin. `sponsor_pays` is never sent to normal users.
MIN_WITHDRAW = max(1, to_int(os.environ.get("TASKPRO_MIN_WITHDRAW", "500"), 500))
WITHDRAW_METHODS = ("jazzcash", "easypaisa", "bank")


def wallet_balance(conn, uid):
    return conn.execute("SELECT COALESCE(SUM(amount),0) FROM wallet_tx WHERE user_id=?", (uid,)).fetchone()[0]


def _earn_item(r, mine=None, detail=False):
    taken = r["taken"]
    item = {"id": r["id"], "title": r["title"], "sponsor": r["sponsor"], "description": r["description"],
            "reward": r["reward"], "slots": r["slots"], "remaining": max(0, r["slots"] - taken),
            "status": r["status"], "min_chars": r["min_chars"],
            "open": r["status"] == "active" and taken < r["slots"]}
    if mine is not None:
        item["my_status"] = mine["status"] if mine else None
        item["my_feedback"] = mine["feedback"] if mine else ""
    if detail:
        item["instructions"] = [x for x in r["instructions"].split("\n") if x]
        item["requirements"] = [x for x in r["requirements"].split("\n") if x]
    return item


_EARN_TAKEN = ("(SELECT COUNT(*) FROM earn_submissions s WHERE s.task_id=e.id AND s.status IN ('pending','approved'))")


def _my_earn_sub(conn, tid, uid):
    return conn.execute("SELECT status, feedback FROM earn_submissions WHERE task_id=? AND user_id=? "
                        "ORDER BY id DESC LIMIT 1", (tid, uid)).fetchone()


@route("GET", "/api/earn", auth="user")
def api_earn_list(ctx):
    rows = ctx.conn.execute("SELECT e.*, " + _EARN_TAKEN + " AS taken FROM earn_tasks e "
                            "WHERE e.status<>'closed' ORDER BY e.id DESC").fetchall()
    items = [_earn_item(r, _my_earn_sub(ctx.conn, r["id"], ctx.user["id"])) for r in rows]
    return {"items": items, "balance": wallet_balance(ctx.conn, ctx.user["id"]), "min_withdraw": MIN_WITHDRAW}


@route("GET", r"/api/earn/(?P<eid>\d+)", auth="user")
def api_earn_detail(ctx, eid):
    r = ctx.conn.execute("SELECT e.*, " + _EARN_TAKEN + " AS taken FROM earn_tasks e WHERE e.id=?", (int(eid),)).fetchone()
    if r is None or r["status"] == "closed":
        raise ApiError(404, "Task not found.", code="not_found")
    return {"task": _earn_item(r, _my_earn_sub(ctx.conn, r["id"], ctx.user["id"]), detail=True)}


@route("POST", r"/api/earn/(?P<eid>\d+)/submit", auth="user")
def api_earn_submit(ctx, eid):
    eid = int(eid)
    content = clean_text(ctx.body.get("content"))
    link = clean_line(ctx.body.get("link"))
    with transaction(ctx.conn):
        t = ctx.conn.execute("SELECT e.*, " + _EARN_TAKEN + " AS taken FROM earn_tasks e WHERE e.id=?", (eid,)).fetchone()
        if t is None or t["status"] == "closed":
            raise ApiError(404, "Task not found.", code="not_found")
        if t["status"] != "active":
            raise ApiError(409, "This task is paused right now.", code="paused")
        mine = _my_earn_sub(ctx.conn, eid, ctx.user["id"])
        if mine and mine["status"] == "approved":
            raise ApiError(409, "You have already completed this task.", code="completed")
        if mine and mine["status"] == "pending":
            raise ApiError(409, "Your submission is still waiting for review.", code="pending_review")
        if t["taken"] >= t["slots"]:
            raise ApiError(409, "All slots for this task are taken.", code="full")
        errors = {}
        if len(content) < t["min_chars"]:
            errors["content"] = "Your answer must be at least %d characters (currently %d)." % (t["min_chars"], len(content))
        elif len(content) > 5000:
            errors["content"] = "Your answer must be at most 5000 characters."
        elif len(re.findall(r"\w+", content)) < 5:
            errors["content"] = "Please write a meaningful answer of at least 5 words."
        elif len(set(content.lower().replace(" ", ""))) < 6:
            errors["content"] = "Your answer looks like filler text. Please describe your actual work."
        if link and (len(link) > 500 or not LINK_RE.match(link)):
            errors["link"] = "Enter a valid link starting with http:// or https:// (max 500 characters)."
        if errors:
            raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
        if ctx.conn.execute("SELECT 1 FROM earn_submissions WHERE user_id=? AND content=?", (ctx.user["id"], content)).fetchone():
            raise ApiError(422, "This answer is identical to one of your earlier submissions.",
                           fields={"content": "Identical to an earlier submission. Write something new."})
        ctx.conn.execute("INSERT INTO earn_submissions(task_id,user_id,content,link,status,submitted_at) "
                         "VALUES(?,?,?,?, 'pending', ?)", (eid, ctx.user["id"], content, link, now()))
        log_activity(ctx.conn, ctx.user["id"], ctx.user["name"], "earn_submit", "Submitted earn task: " + t["title"], ctx.ip)
    return 201, {"ok": True, "message": "Submitted! You get Rs %d once an administrator approves it." % t["reward"]}


@route("GET", "/api/wallet", auth="user")
def api_wallet(ctx):
    c, uid = ctx.conn, ctx.user["id"]
    one = lambda sql: c.execute(sql, (uid,)).fetchone()[0]
    earned = one("SELECT COALESCE(SUM(amount),0) FROM wallet_tx WHERE kind='earn' AND user_id=?")
    paid_out = one("SELECT COALESCE(SUM(amount),0) FROM withdrawals WHERE status='paid' AND user_id=?")
    on_hold = one("SELECT COALESCE(SUM(amount),0) FROM withdrawals WHERE status='pending' AND user_id=?")
    pending_reward = c.execute("SELECT COALESCE(SUM(e.reward),0) FROM earn_submissions s JOIN earn_tasks e ON e.id=s.task_id "
                               "WHERE s.user_id=? AND s.status='pending'", (uid,)).fetchone()[0]
    tx = c.execute("SELECT id,amount,kind,note,created_at FROM wallet_tx WHERE user_id=? ORDER BY id DESC LIMIT 50", (uid,)).fetchall()
    wd = c.execute("SELECT id,amount,method,account,status,note,created_at,processed_at FROM withdrawals "
                   "WHERE user_id=? ORDER BY id DESC LIMIT 30", (uid,)).fetchall()
    return {"balance": wallet_balance(c, uid), "earned": earned, "paid_out": paid_out, "on_hold": on_hold,
            "pending_reward": pending_reward, "min_withdraw": MIN_WITHDRAW, "methods": list(WITHDRAW_METHODS),
            "transactions": [dict(r) for r in tx], "withdrawals": [dict(r) for r in wd]}


def _account_error(method, account):
    if method in ("jazzcash", "easypaisa"):
        digits = re.sub(r"[\s-]", "", account)
        if not re.match(r"^(\+92|0092|0)?3\d{9}$", digits):
            return "Enter a valid mobile number, e.g. 03001234567."
    else:
        if not 8 <= len(account) <= 80 or not re.match(r"^[A-Za-z0-9 \-]+$", account):
            return "Enter your IBAN / account number (8-80 letters and digits)."
    return None


@route("POST", "/api/wallet/withdraw", auth="user")
def api_withdraw(ctx):
    uid = ctx.user["id"]
    amount = to_int(ctx.body.get("amount"), None)
    method = clean_line(ctx.body.get("method")).lower()
    account = clean_line(ctx.body.get("account"))[:80]
    check_rate(ctx.conn, "withdraw:%d" % uid, 10, 3600, 3600, "Too many withdrawal attempts.")
    errors = {}
    if method not in WITHDRAW_METHODS:
        errors["method"] = "Choose JazzCash, Easypaisa or Bank."
    elif _account_error(method, account):
        errors["account"] = _account_error(method, account)
    if amount is None or amount < MIN_WITHDRAW:
        errors["amount"] = "Minimum withdrawal is Rs %d." % MIN_WITHDRAW
    if errors:
        raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
    with transaction(ctx.conn):
        if amount > wallet_balance(ctx.conn, uid):
            raise ApiError(422, "You do not have enough balance.", fields={"amount": "Amount is more than your balance."})
        if ctx.conn.execute("SELECT 1 FROM withdrawals WHERE user_id=? AND status='pending'", (uid,)).fetchone():
            raise ApiError(409, "You already have a withdrawal waiting for payment.", code="pending_withdrawal")
        t = now()
        cur = ctx.conn.execute("INSERT INTO withdrawals(user_id,amount,method,account,status,created_at) VALUES(?,?,?,?, 'pending', ?)",
                               (uid, amount, method, account, t))
        ctx.conn.execute("INSERT INTO wallet_tx(user_id,amount,kind,note,ref_id,created_at) VALUES(?,?, 'withdraw', ?,?,?)",
                         (uid, -amount, "Withdrawal request #%d (%s)" % (cur.lastrowid, method), cur.lastrowid, t))
        log_activity(ctx.conn, uid, ctx.user["name"], "withdraw_request", "Requested withdrawal Rs %d via %s" % (amount, method), ctx.ip)
    return 201, {"ok": True, "message": "Withdrawal requested. It will be paid to your %s account after admin review." % method}


# ---- admin ----

def _earn_payload(ctx):
    b = ctx.body
    errors = {}
    title = clean_line(b.get("title"))
    sponsor = clean_line(b.get("sponsor"))
    description = clean_text(b.get("description"))
    reward, pays = to_int(b.get("reward"), None), to_int(b.get("sponsor_pays"), None)
    slots, min_chars = to_int(b.get("slots"), None), to_int(b.get("min_chars"), 30)
    status = b.get("status") or "active"
    if not 3 <= len(title) <= 120:
        errors["title"] = "Title must be between 3 and 120 characters."
    if not 2 <= len(sponsor) <= 80:
        errors["sponsor"] = "Sponsor name must be between 2 and 80 characters."
    if not 10 <= len(description) <= 1000:
        errors["description"] = "Description must be between 10 and 1000 characters."
    try:
        instructions = split_lines(b.get("instructions"))
        if not instructions:
            errors["instructions"] = "Add at least one instruction line."
    except ValueError as exc:
        instructions, errors["instructions"] = [], str(exc)
    try:
        requirements = split_lines(b.get("requirements"), max_items=20)
    except ValueError as exc:
        requirements, errors["requirements"] = [], str(exc)
    if reward is None or not 0 <= reward <= 100000:
        errors["reward"] = "User reward must be between 0 and 100000."
    if pays is None or not 0 <= pays <= 1000000:
        errors["sponsor_pays"] = "Sponsor payment must be between 0 and 1000000."
    if "reward" not in errors and "sponsor_pays" not in errors and pays < reward:
        errors["sponsor_pays"] = "The sponsor must pay at least the user reward, otherwise you lose money."
    if slots is None or not 1 <= slots <= 100000:
        errors["slots"] = "Slots must be between 1 and 100000."
    if min_chars is None or not 10 <= min_chars <= 2000:
        errors["min_chars"] = "Minimum answer length must be between 10 and 2000."
    if status not in ("active", "paused", "closed"):
        errors["status"] = "Invalid status."
    if errors:
        raise ApiError(422, "Please fix the highlighted fields.", fields=errors)
    return (title, sponsor, description, "\n".join(instructions), "\n".join(requirements), reward, pays, slots, min_chars, status)


@route("GET", "/api/admin/earn", auth="admin")
def api_admin_earn_list(ctx):
    rows = ctx.conn.execute(
        "SELECT e.*, " + _EARN_TAKEN + " AS taken,"
        "(SELECT COUNT(*) FROM earn_submissions s WHERE s.task_id=e.id AND s.status='pending') AS pending,"
        "(SELECT COUNT(*) FROM earn_submissions s WHERE s.task_id=e.id AND s.status='approved') AS approved "
        "FROM earn_tasks e ORDER BY e.id DESC").fetchall()
    items = []
    for r in rows:
        d = _earn_item(r, detail=True)
        d.update({"sponsor_pays": r["sponsor_pays"], "margin": r["sponsor_pays"] - r["reward"],
                  "pending": r["pending"], "approved": r["approved"]})
        items.append(d)
    return {"items": items}


@route("POST", "/api/admin/earn", auth="admin")
def api_admin_earn_create(ctx):
    p = _earn_payload(ctx)
    t = now()
    with transaction(ctx.conn):
        cur = ctx.conn.execute("INSERT INTO earn_tasks(title,sponsor,description,instructions,requirements,reward,sponsor_pays,"
                               "slots,min_chars,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", p + (t, t))
        log_activity(ctx.conn, None, ctx.user["name"], "earn_created", "Created earn task: " + p[0], ctx.ip)
    return 201, {"ok": True, "id": cur.lastrowid, "message": "Earn task created."}


@route("PUT", r"/api/admin/earn/(?P<eid>\d+)", auth="admin")
def api_admin_earn_update(ctx, eid):
    p = _earn_payload(ctx)
    with transaction(ctx.conn):
        if ctx.conn.execute("SELECT 1 FROM earn_tasks WHERE id=?", (int(eid),)).fetchone() is None:
            raise ApiError(404, "Task not found.", code="not_found")
        # Already-approved submissions keep the amounts snapshotted at approval time.
        ctx.conn.execute("UPDATE earn_tasks SET title=?,sponsor=?,description=?,instructions=?,requirements=?,reward=?,"
                         "sponsor_pays=?,slots=?,min_chars=?,status=?,updated_at=? WHERE id=?", p + (now(), int(eid)))
        log_activity(ctx.conn, None, ctx.user["name"], "earn_updated", "Edited earn task: " + p[0], ctx.ip)
    return {"ok": True, "message": "Earn task updated."}


@route("DELETE", r"/api/admin/earn/(?P<eid>\d+)", auth="admin")
def api_admin_earn_delete(ctx, eid):
    with transaction(ctx.conn):
        r = ctx.conn.execute("SELECT * FROM earn_tasks WHERE id=?", (int(eid),)).fetchone()
        if r is None:
            raise ApiError(404, "Task not found.", code="not_found")
        if ctx.conn.execute("SELECT 1 FROM earn_submissions WHERE task_id=? AND status IN ('pending','approved')", (r["id"],)).fetchone():
            raise ApiError(409, "This task has pending or approved submissions. Close it instead of deleting.", code="in_use")
        ctx.conn.execute("DELETE FROM earn_submissions WHERE task_id=?", (r["id"],))
        ctx.conn.execute("DELETE FROM earn_tasks WHERE id=?", (r["id"],))
        log_activity(ctx.conn, None, ctx.user["name"], "earn_deleted", "Deleted earn task: " + r["title"], ctx.ip)
    return {"ok": True, "message": "Earn task deleted."}


@route("GET", "/api/admin/earn/submissions", auth="admin")
def api_admin_earn_subs(ctx):
    page, per, offset = ctx.page(15)
    status = ctx.q("status", "pending")
    where, args = "1=1", []
    if status in ("pending", "approved", "rejected"):
        where, args = "s.status=?", [status]
    base = ("FROM earn_submissions s JOIN users u ON u.id=s.user_id JOIN earn_tasks e ON e.id=s.task_id WHERE " + where)
    total = ctx.conn.execute("SELECT COUNT(*) " + base, args).fetchone()[0]
    rows = ctx.conn.execute(
        "SELECT s.id,s.status,s.submitted_at,s.reviewed_at,s.link,substr(s.content,1,160) AS snippet,s.reward_paid,"
        "u.id AS user_id,u.name AS user_name,u.email AS user_email,e.id AS task_id,e.title AS task_title,e.sponsor,e.reward "
        + base + " ORDER BY " + ("s.id ASC" if status == "pending" else "s.id DESC") + " LIMIT ? OFFSET ?", args + [per, offset]).fetchall()
    counts = dict((r[0], r[1]) for r in ctx.conn.execute("SELECT status, COUNT(*) FROM earn_submissions GROUP BY status"))
    counts = {k: counts.get(k, 0) for k in ("pending", "approved", "rejected")}
    return {"items": [dict(r) for r in rows], "counts": counts, **page_meta(total, page, per)}


@route("GET", r"/api/admin/earn/submissions/(?P<sid>\d+)", auth="admin")
def api_admin_earn_sub_detail(ctx, sid):
    r = ctx.conn.execute(
        "SELECT s.*, u.name AS user_name, u.email AS user_email, e.title AS task_title, e.sponsor, e.reward, e.sponsor_pays, "
        "e.min_chars FROM earn_submissions s JOIN users u ON u.id=s.user_id JOIN earn_tasks e ON e.id=s.task_id "
        "WHERE s.id=?", (int(sid),)).fetchone()
    if r is None:
        raise ApiError(404, "Submission not found.", code="not_found")
    return {"submission": dict(r)}


@route("POST", r"/api/admin/earn/submissions/(?P<sid>\d+)/review", auth="admin")
def api_admin_earn_review(ctx, sid):
    decision = ctx.body.get("decision")
    feedback = clean_text(ctx.body.get("feedback"))[:1000]
    if decision not in ("approve", "reject"):
        raise ApiError(400, "Decision must be approve or reject.")
    if decision == "reject" and len(feedback) < 3:
        raise ApiError(422, "Please explain why the submission is rejected.",
                       fields={"feedback": "Feedback is required when rejecting."})
    with transaction(ctx.conn):
        s = ctx.conn.execute("SELECT s.*, e.reward, e.sponsor_pays, e.title, u.name AS user_name FROM earn_submissions s "
                             "JOIN earn_tasks e ON e.id=s.task_id JOIN users u ON u.id=s.user_id WHERE s.id=?", (int(sid),)).fetchone()
        if s is None:
            raise ApiError(404, "Submission not found.", code="not_found")
        if s["status"] != "pending":
            raise ApiError(409, "This submission has already been reviewed.", code="already_reviewed")
        t = now()
        if decision == "approve":
            ctx.conn.execute("UPDATE earn_submissions SET status='approved',feedback=?,reviewed_at=?,reviewed_by=?,reward_paid=?,"
                             "sponsor_paid=? WHERE id=?", (feedback, t, ctx.user["id"], s["reward"], s["sponsor_pays"], s["id"]))
            ctx.conn.execute("INSERT INTO wallet_tx(user_id,amount,kind,note,ref_id,created_at) VALUES(?,?, 'earn', ?,?,?)",
                             (s["user_id"], s["reward"], "Earned: " + s["title"], s["id"], t))
        else:
            ctx.conn.execute("UPDATE earn_submissions SET status='rejected',feedback=?,reviewed_at=?,reviewed_by=? WHERE id=?",
                             (feedback, t, ctx.user["id"], s["id"]))
        log_activity(ctx.conn, s["user_id"], ctx.user["name"], "earn_" + decision,
                     "%s earn task '%s' for %s" % ("Approved" if decision == "approve" else "Rejected", s["title"], s["user_name"]), ctx.ip)
    return {"ok": True, "message": ("Approved. Rs %d added to the user's wallet." % s["reward"]) if decision == "approve"
            else "Rejected. The user can read your feedback and resubmit."}


@route("GET", "/api/admin/withdrawals", auth="admin")
def api_admin_withdrawals(ctx):
    status = ctx.q("status", "pending")
    where, args = ("w.status=?", [status]) if status in ("pending", "paid", "rejected") else ("1=1", [])
    rows = ctx.conn.execute(
        "SELECT w.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone FROM withdrawals w "
        "JOIN users u ON u.id=w.user_id WHERE " + where + " ORDER BY w.id " + ("ASC" if status == "pending" else "DESC") + " LIMIT 100", args).fetchall()
    return {"items": [dict(r) for r in rows], "summary": earn_summary(ctx.conn)}


@route("POST", r"/api/admin/withdrawals/(?P<wid>\d+)/process", auth="admin")
def api_admin_withdrawal_process(ctx, wid):
    decision = ctx.body.get("decision")
    note = clean_text(ctx.body.get("note"))[:300]
    if decision not in ("paid", "reject"):
        raise ApiError(400, "Decision must be paid or reject.")
    if decision == "reject" and len(note) < 3:
        raise ApiError(422, "Please write the reason.", fields={"note": "Reason is required when rejecting."})
    with transaction(ctx.conn):
        w = ctx.conn.execute("SELECT w.*, u.name AS user_name FROM withdrawals w JOIN users u ON u.id=w.user_id WHERE w.id=?",
                             (int(wid),)).fetchone()
        if w is None:
            raise ApiError(404, "Withdrawal not found.", code="not_found")
        if w["status"] != "pending":
            raise ApiError(409, "This withdrawal was already processed.", code="already_processed")
        t = now()
        new = "paid" if decision == "paid" else "rejected"
        ctx.conn.execute("UPDATE withdrawals SET status=?,note=?,processed_at=?,processed_by=? WHERE id=?",
                         (new, note, t, ctx.user["id"], w["id"]))
        if decision == "reject":
            ctx.conn.execute("INSERT INTO wallet_tx(user_id,amount,kind,note,ref_id,created_at) VALUES(?,?, 'refund', ?,?,?)",
                             (w["user_id"], w["amount"], "Withdrawal #%d refunded" % w["id"], w["id"], t))
        log_activity(ctx.conn, w["user_id"], ctx.user["name"], "withdraw_" + new,
                     "Withdrawal Rs %d for %s marked %s" % (w["amount"], w["user_name"], new), ctx.ip)
    return {"ok": True, "message": "Marked as paid." if decision == "paid" else "Rejected and the amount returned to the user's wallet."}


def earn_summary(conn):
    one = lambda sql: conn.execute(sql).fetchone()[0]
    revenue = one("SELECT COALESCE(SUM(sponsor_paid),0) FROM earn_submissions WHERE status='approved'")
    owed = one("SELECT COALESCE(SUM(reward_paid),0) FROM earn_submissions WHERE status='approved'")
    return {"revenue": revenue, "user_rewards": owed, "profit": revenue - owed,
            "paid_out": one("SELECT COALESCE(SUM(amount),0) FROM withdrawals WHERE status='paid'"),
            "pending_withdrawals": one("SELECT COALESCE(SUM(amount),0) FROM withdrawals WHERE status='pending'"),
            "pending_withdrawal_count": one("SELECT COUNT(*) FROM withdrawals WHERE status='pending'"),
            "pending_reviews": one("SELECT COUNT(*) FROM earn_submissions WHERE status='pending'"),
            "wallet_liability": one("SELECT COALESCE(SUM(amount),0) FROM wallet_tx")}


# --------------------------------------------------------------------------
# HTTP server
# --------------------------------------------------------------------------
MIME_OVERRIDES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                  ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json"}


class Handler(BaseHTTPRequestHandler):
    server_version = "TaskPro"
    sys_version = ""
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.log_date_time_string(), fmt % args))

    # -- helpers --------------------------------------------------------
    def client_ip(self):
        if TRUST_PROXY:
            fwd = self.headers.get("X-Forwarded-For")
            if fwd:
                return fwd.split(",")[0].strip()[:64]
        return self.client_address[0]

    def _send(self, status, body, ctype, headers=None, head=False):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in SECURITY_HEADERS:
            self.send_header(k, v)
        if SECURE_COOKIES:
            self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        for k, v in (headers or []):
            self.send_header(k, v)
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def _json(self, status, data, headers=None):
        body = json.dumps(data, separators=(",", ":")).encode("utf-8")
        hdrs = [("Cache-Control", "no-store")] + list(headers or [])
        self._send(status, body, "application/json; charset=utf-8", hdrs)

    def _read_json(self):
        length = to_int(self.headers.get("Content-Length"), 0) or 0
        if length > MAX_BODY:
            self.close_connection = True
            raise ApiError(413, "Request is too large.")
        raw = self.rfile.read(length) if length > 0 else b""
        if not raw:
            return {}
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype != "application/json":
            raise ApiError(415, "Content-Type must be application/json.")
        try:
            data = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise ApiError(400, "Invalid JSON body.")
        if not isinstance(data, dict):
            raise ApiError(400, "JSON body must be an object.")
        return data

    # -- dispatch -------------------------------------------------------
    def _handle(self, method):
        try:
            parsed = urlparse(self.path)
            path = parsed.path
            if path.startswith("/api/"):
                self._api(method, path, parse_qs(parsed.query))
            elif method in ("GET", "HEAD"):
                self._static(path, head=(method == "HEAD"))
            else:
                raise ApiError(405, "Method not allowed.")
        except ApiError as exc:
            payload = {"error": exc.message}
            if exc.code:
                payload["code"] = exc.code
            if exc.fields:
                payload["fields"] = exc.fields
            payload.update(exc.extra)
            self._json(exc.status, payload)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception:
            sys.stderr.write(traceback.format_exc())
            try:
                self._json(500, {"error": "Something went wrong on the server. Please try again."})
            except Exception:
                self.close_connection = True

    def do_GET(self):
        self._handle("GET")

    def do_HEAD(self):
        self._handle("HEAD")

    def do_POST(self):
        self._handle("POST")

    def do_PUT(self):
        self._handle("PUT")

    def do_PATCH(self):
        self._handle("PATCH")

    def do_DELETE(self):
        self._handle("DELETE")

    # -- API ------------------------------------------------------------
    def _api(self, method, path, query):
        if method not in ("GET", "HEAD"):
            if self.headers.get("X-Requested-With") != "TaskPro":
                self.close_connection = True
                raise ApiError(403, "Invalid request.")
            origin = self.headers.get("Origin")
            if origin and urlparse(origin).netloc != (self.headers.get("Host") or ""):
                self.close_connection = True
                raise ApiError(403, "Cross-origin request blocked.")
        body = self._read_json() if method in ("POST", "PUT", "PATCH", "DELETE") else {}
        if method == "HEAD":
            method = "GET"

        matched, allowed = None, False
        for m, rx, fn, auth in ROUTES:
            hit = rx.match(path)
            if hit:
                allowed = True
                if m == method:
                    matched = (fn, hit.groupdict(), auth)
                    break
        if matched is None:
            raise ApiError(405 if allowed else 404, "Method not allowed." if allowed else "Not found.")
        fn, params, auth = matched

        conn = get_conn()
        try:
            ctx = Ctx(self, conn, query, body, self.client_ip())
            row = current_session(conn, self.headers.get("Cookie"))
            if row is not None:
                ctx.user, ctx.session_id = row, row["sid"]
            if auth in ("user", "admin") and ctx.user is None:
                raise ApiError(401, "Please log in to continue.", code="auth_required")
            if auth == "admin" and ctx.user["role"] != "admin":
                with transaction(conn):
                    log_activity(conn, ctx.user["id"], ctx.user["name"], "admin_denied",
                                 "Blocked attempt to use admin API: %s" % path[:120], ctx.ip)
                raise ApiError(403, "Administrator access required.", code="forbidden")
            try:
                result = fn(ctx, **params)
            except sqlite3.IntegrityError:
                sys.stderr.write(traceback.format_exc())
                raise ApiError(409, "That action conflicts with existing data.")
            status, data = result if isinstance(result, tuple) else (200, result)
            self._json(status, data, ctx.out_headers)
        finally:
            conn.close()

    # -- static files ---------------------------------------------------
    def _static(self, path, head=False):
        if path == "/dev/mailbox":
            return self._dev_mailbox(head)
        rel = unquote(path).lstrip("/")
        if "\x00" in rel:
            raise ApiError(400, "Bad request.")
        if rel == "":
            rel = "index.html"
        if FLAT_MODE:
            # Flat repo layout (all files in one folder): serve ONLY the known frontend files.
            name = os.path.basename(rel)
            if name in FLAT_FILES:
                full = os.path.join(BASE_DIR, name)
                inside = os.path.isfile(full)
            else:
                full, inside = os.path.join(BASE_DIR, "index.html"), False
        else:
            full = os.path.realpath(os.path.join(STATIC_DIR, rel))
            inside = full == STATIC_DIR or full.startswith(STATIC_DIR + os.sep)
        if not inside or not os.path.isfile(full):
            if "." in os.path.basename(rel):
                raise ApiError(404, "Not found.")
            full = os.path.join(BASE_DIR if FLAT_MODE else STATIC_DIR, "index.html")
        st = os.stat(full)
        etag = '"%x-%x"' % (st.st_mtime_ns, st.st_size)
        ext = os.path.splitext(full)[1].lower()
        ctype = MIME_OVERRIDES.get(ext) or mimetypes.guess_type(full)[0] or "application/octet-stream"
        if self.headers.get("If-None-Match") == etag:
            return self._send(304, b"", ctype, [("ETag", etag), ("Cache-Control", "no-cache")])
        with open(full, "rb") as fh:
            data = fh.read()
        self._send(200, data, ctype, [("ETag", etag), ("Cache-Control", "no-cache")], head=head)

    def _dev_mailbox(self, head=False):
        if SMTP_HOST or not is_loopback(self.client_address[0]):
            raise ApiError(404, "Not found.")
        conn = get_conn()
        try:
            rows = conn.execute("SELECT * FROM outbox ORDER BY id DESC LIMIT 30").fetchall()
        finally:
            conn.close()
        items = []
        for r in rows:
            body = h_esc(r["body"])
            body = re.sub(r"(https?://[^\s]+)", lambda m: '<a href="%s">%s</a>' % (m.group(1), m.group(1)), body)
            items.append('<article><div class="meta">To: <b>%s</b> &middot; %s</div><h3>%s</h3><pre>%s</pre></article>' % (
                h_esc(r["to_email"]), time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(r["created_at"])),
                h_esc(r["subject"]), body))
        page = ("<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
                "<title>TaskPro Dev Mailbox</title><style>body{font-family:system-ui,Arial,sans-serif;background:#0b1530;color:#e8eefc;"
                "max-width:760px;margin:0 auto;padding:24px}h1{font-size:22px}p.note{color:#93a3c4;font-size:14px}"
                "article{background:#101a33;border:1px solid #1f2d52;border-radius:12px;padding:16px 18px;margin:14px 0}"
                ".meta{color:#93a3c4;font-size:13px}h3{margin:8px 0}pre{white-space:pre-wrap;word-break:break-all;font:14px/1.6 inherit;margin:0}"
                "a{color:#6ea8ff}</style></head><body><h1>TaskPro Dev Mailbox</h1>"
                "<p class='note'>Development only: no SMTP server is configured, so verification and password-reset emails "
                "are shown here (visible only from this computer). Set TASKPRO_SMTP_* variables to send real emails.</p>%s</body></html>"
                % ("".join(items) or "<p>No emails yet.</p>")).encode("utf-8")
        self._send(200, page, "text/html; charset=utf-8", [("Cache-Control", "no-store")], head=head)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 64


# --------------------------------------------------------------------------
# Admin bootstrap + CLI
# --------------------------------------------------------------------------
def create_admin(conn, email, name, password):
    email = email.strip().lower()
    if not EMAIL_RE.match(email):
        raise SystemExit("Invalid admin email: %s" % email)
    err = password_error(password, email)
    if err:
        raise SystemExit("Invalid admin password: %s" % err)
    conn.execute("INSERT INTO users(name,email,phone,password_hash,role,status,email_verified,created_at) "
                 "VALUES(?,?,?,?, 'admin','active',1,?)", (name, email, "", hash_password(password), now()))


def bootstrap_admin(conn):
    if conn.execute("SELECT 1 FROM users WHERE role='admin'").fetchone():
        return
    email = os.environ.get("TASKPRO_ADMIN_EMAIL", "admin@taskpro.local")
    password = os.environ.get("TASKPRO_ADMIN_PASSWORD")
    generated = False
    if not password:
        password = secrets.token_urlsafe(12) + "a1"
        generated = True
    create_admin(conn, email, os.environ.get("TASKPRO_ADMIN_NAME", "Administrator"), password)
    print("[setup] Administrator account created: %s" % email)
    if generated:
        path = os.path.join(DATA_DIR, "FIRST_ADMIN_LOGIN.txt")
        with open(path, "w") as fh:
            fh.write("TaskPro administrator login\nEmail:    %s\nPassword: %s\n\nChange this password after first login, then delete this file.\n"
                     % (email, password))
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
        print("[setup] Generated admin password: %s   (also saved to %s)" % (password, path))


def main():
    if len(sys.argv) >= 2 and sys.argv[1] == "create-admin":
        if len(sys.argv) < 3:
            raise SystemExit("Usage: python3 server.py create-admin EMAIL [NAME]")
        init_db()
        pw = os.environ.get("TASKPRO_ADMIN_PASSWORD") or getpass.getpass("Password for new admin: ")
        conn = get_conn()
        try:
            create_admin(conn, sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "Administrator", pw)
        except sqlite3.IntegrityError:
            raise SystemExit("A user with that email already exists.")
        finally:
            conn.close()
        print("Administrator created.")
        return

    init_db()
    try:
        httpd = Server((HOST, PORT), Handler)
    except OSError as exc:
        raise SystemExit("Could not start on %s:%d (%s). Set another port with PORT=8080." % (HOST, PORT, exc))
    print("\n  TaskPro is running  ->  http://%s:%d" % ("localhost" if HOST in ("127.0.0.1", "0.0.0.0") else HOST, PORT))
    if not SMTP_HOST:
        print("  Dev mailbox (emails)  ->  http://localhost:%d/dev/mailbox" % PORT)
    print("  Press Ctrl+C to stop.\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
