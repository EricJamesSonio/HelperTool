"""Small HTTP client built on the standard library.

It refuses to send a request outside the allowed origins and stops at a request or time budget.
"""
import ssl
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

MAX_BODY = 300000
USER_AGENT = "ES Code-SecurityCrawler/1"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def is_local(host):
    host = (host or "").lower()
    if host in ("localhost", "::1", "[::1]"):
        return True
    if host.startswith(("127.", "10.", "192.168.")):
        return True
    if host.startswith("172."):
        try:
            second = int(host.split(".")[1])
        except (IndexError, ValueError):
            return False
        return 16 <= second <= 31
    return False


class Client:
    def __init__(self, allowed_origins, max_requests, timeout, deadline):
        self.allowed = set(allowed_origins)
        self.max_requests = max_requests
        self.timeout = timeout
        self.deadline = deadline
        self.count = 0
        context = ssl._create_unverified_context()
        self._local = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=context))
        self._strict = urllib.request.build_opener(_NoRedirect)

    def exhausted(self):
        return self.count >= self.max_requests or time.time() >= self.deadline

    def _fail(self, url, message):
        return {
            "status": 0,
            "headers": {},
            "cookies": [],
            "body": "",
            "ctype": "",
            "url": url,
            "ms": 0,
            "error": message,
        }

    def get(self, url, method="GET", headers=None):
        parsed = urlparse(url)
        origin = "%s://%s" % (parsed.scheme, parsed.netloc)
        if origin not in self.allowed:
            return self._fail(url, "blocked: outside the allowed origins")
        if self.exhausted():
            return self._fail(url, "budget reached")
        self.count += 1
        try:
            req = urllib.request.Request(url, method=method)
            req.add_header("User-Agent", USER_AGENT)
            req.add_header("Accept", "*/*")
            for key, value in (headers or {}).items():
                req.add_header(key, value)
        except Exception as err:
            return self._fail(url, type(err).__name__)
        opener = self._local if is_local(parsed.hostname) else self._strict
        started = time.time()
        try:
            resp = opener.open(req, timeout=self.timeout)
        except urllib.error.HTTPError as err:
            resp = err
        except Exception as err:
            return self._fail(url, type(err).__name__)
        try:
            raw = resp.read(MAX_BODY)
            header_map = dict((key.lower(), value) for key, value in resp.headers.items())
            cookies = resp.headers.get_all("Set-Cookie") or []
            status = getattr(resp, "status", None) or getattr(resp, "code", 0)
        except Exception as err:
            return self._fail(url, type(err).__name__)
        finally:
            try:
                resp.close()
            except Exception:
                pass
        time.sleep(0.01)
        return {
            "status": int(status),
            "headers": header_map,
            "cookies": list(cookies),
            "body": raw.decode("utf-8", "replace"),
            "ctype": header_map.get("content-type", "").lower(),
            "url": url,
            "ms": int((time.time() - started) * 1000),
            "error": None,
        }