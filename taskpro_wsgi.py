# -*- coding: utf-8 -*-
"""WSGI adapter so TaskPro can run on WSGI hosts such as PythonAnywhere.

It reuses the exact same request handler as `python3 server.py`, so behaviour is identical.
Environment variables (TASKPRO_*) must be set BEFORE this module is imported.
"""
import io
import os
import sys
from email.message import Message
from urllib.parse import quote

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import server  # noqa: E402

server.init_db()  # create tables, seed the 100 tasks, create the first admin

_HOP_BY_HOP = {"connection", "keep-alive", "transfer-encoding", "te", "trailer", "upgrade",
               "proxy-authenticate", "proxy-authorization"}


class _Request(server.Handler):
    """The normal handler, fed from a WSGI environ instead of a socket."""

    def __init__(self, environ, body):  # deliberately does not call the socket-based __init__
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self.request_version = "HTTP/1.1"
        self.command = environ.get("REQUEST_METHOD", "GET").upper()
        path = quote(environ.get("PATH_INFO", "") or "/", safe="/:@!$&'()*+,;=-._~")
        if environ.get("QUERY_STRING"):
            path += "?" + environ["QUERY_STRING"]
        self.path = path
        self.requestline = "%s %s HTTP/1.1" % (self.command, path)
        self.client_address = (environ.get("REMOTE_ADDR", "127.0.0.1"), 0)
        self.close_connection = True
        headers = Message()
        for key, value in environ.items():
            if key.startswith("HTTP_"):
                headers[key[5:].replace("_", "-").title()] = value
        if environ.get("CONTENT_TYPE"):
            headers["Content-Type"] = environ["CONTENT_TYPE"]
        if environ.get("CONTENT_LENGTH"):
            headers["Content-Length"] = environ["CONTENT_LENGTH"]
        self.headers = headers

    def log_message(self, fmt, *args):
        pass

    def log_request(self, *args, **kwargs):
        pass


def application(environ, start_response):
    try:
        length = int(environ.get("CONTENT_LENGTH") or 0)
    except ValueError:
        length = 0
    # Bodies above the limit are never read; the handler answers 413 by itself.
    body = environ["wsgi.input"].read(length) if 0 < length <= server.MAX_BODY else b""
    req = _Request(environ, body)
    handler = getattr(req, "do_" + req.command, None)
    if handler is None:
        start_response("405 Method Not Allowed", [("Content-Type", "text/plain"), ("Content-Length", "18")])
        return [b"Method not allowed"]
    handler()
    raw = req.wfile.getvalue()
    head, _, payload = raw.partition(b"\r\n\r\n")
    lines = head.split(b"\r\n")
    status = lines[0].decode("latin-1").split(" ", 1)[1]
    out = []
    for line in lines[1:]:
        name, _, value = line.decode("latin-1").partition(":")
        if name.strip().lower() not in _HOP_BY_HOP:
            out.append((name.strip(), value.strip()))
    start_response(status, out)
    return [payload]
