"""Same-origin crawler. It only sends GET requests to the allowed origins."""
import hashlib
import re
import time
from collections import deque
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urldefrag, urljoin, urlparse

import patterns
from http_client import is_local

CSRF_NAMES = re.compile(r"csrf|xsrf|_token|authenticity|requestverification", re.I)
TEXT_TYPES = ("text", "search", "email", "url", "tel", "number", "hidden", "textarea", "select")
DEV_MARKERS = (
    "/@vite/client",
    "/@react-refresh",
    "webpack-dev-server",
    "__webpack_hmr",
    "__nextjs_source-map",
    "__nextjs_original-stack-frame",
    "__nextjs_launch-editor",
    "next-devtools",
    "webpack-internal:///",
)


def note_dev_markers(text, markers):
    for marker in DEV_MARKERS:
        if marker in text:
            markers.add(marker)

HEADER_RULES = (
    ("csp", lambda h: bool(h.get("content-security-policy"))),
    ("nosniff", lambda h: "nosniff" in h.get("x-content-type-options", "").lower()),
    (
        "frame",
        lambda h: bool(h.get("x-frame-options")) or "frame-ancestors" in h.get("content-security-policy", "").lower(),
    ),
    ("referrer", lambda h: bool(h.get("referrer-policy"))),
)


def origin_of(url):
    parsed = urlparse(url)
    return "%s://%s" % (parsed.scheme, parsed.netloc)


def digest(text):
    return hashlib.sha256(text[:3000].encode("utf-8", "replace")).hexdigest()


class PageParser(HTMLParser):
    def __init__(self):
        HTMLParser.__init__(self, convert_charrefs=True)
        self.links = []
        self.forms = []
        self.scripts = []
        self.unsafe_blank = []
        self.title = ""
        self._in_title = False
        self._form = None

    def handle_starttag(self, tag, attrs):
        a = dict((key.lower(), value or "") for key, value in attrs)
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
            rel = a.get("rel", "").lower()
            if a.get("target", "").lower() == "_blank" and "noopener" not in rel and "noreferrer" not in rel:
                self.unsafe_blank.append(a["href"])
        elif tag == "form":
            self._form = {"action": a.get("action", ""), "method": a.get("method", "get").lower(), "fields": []}
            self.forms.append(self._form)
        elif tag in ("input", "textarea", "select") and self._form is not None and a.get("name"):
            self._form["fields"].append({"name": a["name"], "type": a.get("type", tag).lower()})
        elif tag == "script" and a.get("src"):
            self.scripts.append({"src": a["src"], "integrity": bool(a.get("integrity"))})
        elif tag == "title":
            self._in_title = True

    def handle_endtag(self, tag):
        if tag == "form":
            self._form = None
        elif tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title and len(self.title) < 200:
            self.title += data


def accept(url, allowed):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False
    if origin_of(url) not in allowed:
        return False
    return not patterns.SKIP_EXT.search(parsed.path)


def resolve(base, href):
    value = (href or "").strip()
    if not value or value.startswith(("#", "mailto:", "tel:", "javascript:", "data:", "blob:")):
        return None
    return urldefrag(urljoin(base, value))[0]


def detect_catch_all(client, base_url):
    probe = urljoin(base_url, "/__sec_probe_%d__" % int(time.time()))
    res = client.get(probe)
    if res["status"] == 200 and "html" in res["ctype"] and res["body"]:
        return True, digest(res["body"])
    return False, ""


def parse_cookie(raw, page):
    parts = [item.strip() for item in raw.split(";")]
    name = parts[0].split("=")[0]
    flags = [item.lower() for item in parts[1:]]
    return {
        "page": page,
        "name": name,
        "httpOnly": "httponly" in flags,
        "secure": "secure" in flags,
        "sameSite": any(flag.startswith("samesite=") for flag in flags),
    }


def note_params(param_keys, url):
    parsed = urlparse(url)
    if not parsed.query:
        return
    keys = [key for key, _ in parse_qsl(parsed.query, keep_blank_values=True) if key]
    if not keys:
        return
    base = "%s://%s%s" % (parsed.scheme, parsed.netloc, parsed.path)
    param_keys.setdefault(base, set()).update(keys)


def record_form(page_url, form, out, param_keys):
    action = urldefrag(urljoin(page_url, form["action"] or ""))[0]
    fields = form["fields"]
    types = [field["type"] for field in fields]
    has_password = "password" in types
    has_csrf = any(CSRF_NAMES.search(field["name"]) for field in fields)
    parsed = urlparse(action)
    insecure = has_password and parsed.scheme == "http" and not is_local(parsed.hostname)
    out["forms"].append(
        {
            "page": page_url,
            "action": action,
            "method": form["method"],
            "fields": [field["name"] for field in fields][:20],
            "hasPassword": has_password,
            "hasCsrf": has_csrf,
            "insecure": insecure,
        }
    )
    if form["method"] == "get":
        keys = [field["name"] for field in fields if field["type"] in TEXT_TYPES]
        if keys:
            base = "%s://%s%s" % (parsed.scheme, parsed.netloc, parsed.path)
            param_keys.setdefault(base, set()).update(keys)


def seed_site_files(client, base_url, allowed, queue):
    robots = client.get(urljoin(base_url, "/robots.txt"))
    if robots["status"] == 200 and "html" not in robots["ctype"]:
        for line in robots["body"].splitlines()[:200]:
            match = re.match(r"\s*(?:allow|disallow):\s*(/[^\s*$]*)", line, re.I)
            if match and len(match.group(1)) > 1:
                queue.append((urljoin(base_url, match.group(1)), 1))
    sitemap = client.get(urljoin(base_url, "/sitemap.xml"))
    if sitemap["status"] == 200 and "html" not in sitemap["ctype"]:
        for loc in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", sitemap["body"])[:30]:
            if accept(loc, allowed):
                queue.append((loc, 1))


def clean_candidate(raw, allowed):
    value = raw.split("#")[0].split("?")[0]
    if patterns.INTERNAL_ENDPOINT_RE.search(value):
        return None
    if value.startswith("http"):
        if accept(value, allowed) and not patterns.JS_SKIP.search(value):
            return value
        return None
    if len(value) < 2 or any(mark in value for mark in ("${", "{", ":", "*")):
        return None
    if patterns.SKIP_EXT.search(value) or patterns.JS_SKIP.search(value):
        return None
    if value.startswith(("/src/", "/assets/", "/static/", "/public/", "/images/")) or value.count("/") > 6:
        return None
    return value


def find_candidates(client, script_urls, limits, dev_markers=None):
    candidates = {}
    queue = deque(script_urls)
    seen = set()
    fetched = 0
    while queue and fetched < limits["maxJs"] and not client.exhausted():
        url = queue.popleft()
        if url in seen:
            continue
        seen.add(url)
        res = client.get(url)
        fetched += 1
        if res["error"] or res["status"] != 200:
            continue
        body = res["body"]
        if dev_markers is not None:
            note_dev_markers(body, dev_markers)
        for rx in patterns.JS_URL_RES:
            for match in rx.finditer(body):
                value = clean_candidate(match.group(1), client.allowed)
                if value and len(candidates) < 200:
                    candidates.setdefault(value, urlparse(url).path)
        for rx in patterns.JS_IMPORT_RES:
            for match in rx.finditer(body):
                target = urljoin(url, match.group(1))
                if accept(target, client.allowed) and not patterns.JS_SKIP.search(target) and target not in seen:
                    queue.append(target)
    return candidates, fetched


def probe_endpoints(client, candidates, limits):
    found = []
    seen = set()
    origins = sorted(client.allowed)
    for path, source in list(candidates.items())[: limits["maxEndpoints"]]:
        if patterns.INTERNAL_ENDPOINT_RE.search(urlparse(path).path):
            continue
        targets = [path] if path.startswith("http") else [origin + path for origin in origins]
        for target in targets:
            if target in seen or client.exhausted():
                continue
            seen.add(target)
            res = client.get(target, headers={"Accept": "application/json"})
            if res["error"] or res["status"] in (0, 404, 405):
                continue
            status = res["status"]
            protected = status in (401, 403) or 300 <= status < 400
            if "html" in res["ctype"] and not protected:
                continue
            found.append(
                {
                    "url": target,
                    "status": status,
                    "json": "json" in res["ctype"],
                    "protected": status in (401, 403) or 300 <= status < 400,
                    "source": source,
                }
            )
    return found


def crawl(client, base_url, limits, progress):
    allowed = client.allowed
    out = {
        "pages": [],
        "forms": [],
        "scripts": [],
        "unsafeLinks": [],
        "cookies": [],
        "params": [],
        "headers": {},
        "endpoints": [],
        "jsFiles": 0,
        "spa": False,
        "devMarkers": [],
    }
    dev_markers = set()
    spa, fingerprint = detect_catch_all(client, base_url)
    out["spa"] = spa
    seen = set()
    queue = deque([(base_url, 0)])
    seed_site_files(client, base_url, allowed, queue)
    script_urls = []
    script_seen = set()
    cookie_seen = set()
    param_keys = {}
    header_stats = dict((name, {"have": 0, "lack": []}) for name, _ in HEADER_RULES)
    progress("crawl", 5, "Looking for pages and forms")

    while queue and len(out["pages"]) < limits["maxPages"] and not client.exhausted():
        url, depth = queue.popleft()
        if url in seen:
            continue
        seen.add(url)
        res = client.get(url)
        if res["error"]:
            continue
        note_dev_markers(res["body"], dev_markers)
        page = {
            "url": url,
            "status": res["status"],
            "type": res["ctype"].split(";")[0],
            "title": "",
            "depth": depth,
        }
        out["pages"].append(page)
        for raw in res["cookies"]:
            cookie = parse_cookie(raw, url)
            if cookie["name"] not in cookie_seen and len(out["cookies"]) < 60:
                cookie_seen.add(cookie["name"])
                out["cookies"].append(cookie)
        note_params(param_keys, url)
        if "html" not in res["ctype"] or res["status"] >= 400:
            continue
        parser = PageParser()
        try:
            parser.feed(res["body"])
        except Exception:
            pass
        page["title"] = parser.title.strip()[:120]
        if res["status"] == 200:
            for name, test in HEADER_RULES:
                bucket = header_stats[name]
                if test(res["headers"]):
                    bucket["have"] += 1
                else:
                    bucket["lack"].append(url)
        for form in parser.forms[:20]:
            if len(out["forms"]) < 40:
                record_form(url, form, out, param_keys)
        for item in parser.scripts:
            src = resolve(url, item["src"])
            if not src or src in script_seen or len(out["scripts"]) >= 60:
                continue
            script_seen.add(src)
            external = origin_of(src) not in allowed
            out["scripts"].append({"page": url, "src": src, "external": external, "integrity": item["integrity"]})
            if not external and accept(src, allowed) and not patterns.JS_SKIP.search(src):
                script_urls.append(src)
        for href in parser.unsafe_blank[:5]:
            if len(out["unsafeLinks"]) < 30:
                out["unsafeLinks"].append({"page": url, "href": href[:200]})
        for href in parser.links:
            target = resolve(url, href)
            if not target or not accept(target, allowed):
                continue
            note_params(param_keys, target)
            if target not in seen and depth < limits["maxDepth"]:
                queue.append((target, depth + 1))
        if len(out["pages"]) % 5 == 0:
            progress("crawl", 20, "Crawled %d page(s)" % len(out["pages"]))

    out["params"] = [
        {"url": base, "keys": sorted(keys)[:6]} for base, keys in list(param_keys.items())[:30]
    ]
    out["headers"] = dict(
        (name, {"have": stat["have"], "lack": stat["lack"][:10]}) for name, stat in header_stats.items()
    )
    progress("scripts", 45, "Reading %d script file(s) for API calls" % len(script_urls))
    candidates, fetched = find_candidates(client, script_urls, limits, dev_markers)
    out["devMarkers"] = sorted(dev_markers)
    out["jsFiles"] = fetched
    progress("endpoints", 60, "Checking %d possible API path(s)" % len(candidates))
    out["endpoints"] = probe_endpoints(client, candidates, limits)
    return out, fingerprint