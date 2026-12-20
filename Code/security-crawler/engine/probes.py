"""Read-only probes. Every request is a GET sent to an allowed origin."""
import hashlib
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import patterns
from crawler import digest


def with_param(url, key, value):
    parsed = urlparse(url)
    pairs = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True) if k != key]
    pairs.append((key, value))
    return urlunparse(parsed._replace(query=urlencode(pairs)))


def first_match(rules, text):
    for name, rx in rules:
        if rx.search(text):
            return name
    return ""


def label(url, key):
    parsed = urlparse(url)
    return "GET %s?%s=<probe>" % (parsed.path or "/", key)


def sensitive_paths(client, fingerprint, stats, found):
    for origin in sorted(client.allowed):
        for path, rx, severity, title, html_ok in patterns.SENSITIVE:
            if client.exhausted():
                return
            res = client.get(origin + path)
            stats["paths"] += 1
            if res["error"] or res["status"] != 200 or not res["body"]:
                continue
            if "html" in res["ctype"] and not html_ok:
                continue
            if fingerprint and digest(res["body"]) == fingerprint:
                continue
            if not rx.search(res["body"][:200000]):
                continue
            found.append(
                {
                    "kind": "sensitive-path",
                    "severity": severity,
                    "confidence": "confirmed",
                    "url": origin + path,
                    "param": "",
                    "title": "%s is publicly readable (%s)" % (title, path),
                    "detail": "The path answered 200 with content that matches a %s." % title.lower(),
                    "evidence": "GET %s -> 200 with matching content (content not stored)" % path,
                }
            )


def build_targets(data, limits):
    targets = []
    seen = set()
    for entry in data["params"]:
        for key in entry["keys"][:4]:
            marker = (entry["url"], key)
            if marker not in seen:
                seen.add(marker)
                targets.append((entry["url"], key, True))
    guesses = [ep for ep in data["endpoints"] if ep["status"] == 200 and ep["json"]][:8]
    for ep in guesses:
        for key in ("id", "q", "search"):
            marker = (ep["url"], key)
            if marker not in seen:
                seen.add(marker)
                targets.append((ep["url"], key, False))
    return targets[: limits["maxTargets"]]


def probe_xss(client, url, key, stats, found):
    marker = "zqx" + hashlib.sha256((url + key).encode("utf-8")).hexdigest()[:6]
    payload = marker + "<\"'>"
    res = client.get(with_param(url, key, payload))
    stats["xss"] += 1
    if res["error"] or "html" not in res["ctype"]:
        return
    if payload in res["body"]:
        found.append(
            {
                "kind": "xss",
                "severity": "high",
                "confidence": "confirmed",
                "url": url,
                "param": key,
                "title": "Parameter \"%s\" is reflected without escaping" % key,
                "detail": "A harmless canary containing < and quotes came back unchanged in an HTML response.",
                "evidence": label(url, key) + " -> the canary appeared raw in the HTML",
            }
        )


def probe_sqli(client, url, key, stats, found):
    res = client.get(with_param(url, key, "'"))
    stats["sqli"] += 1
    if res["error"]:
        return
    baseline = None
    baseline_sql = ""
    signature = first_match(patterns.SQL_ERRORS, res["body"])
    if not signature and res["status"] >= 500:
        leak = first_match(patterns.STACK_LEAKS, res["body"])
        if leak:
            baseline = client.get(with_param(url, key, "1"))
            baseline_leak = ""
            if not baseline["error"]:
                baseline_leak = first_match(patterns.STACK_LEAKS, baseline["body"])
            if not baseline["error"] and not baseline_leak:
                found.append(
                    {
                        "kind": "error-leak",
                        "severity": "medium",
                        "confidence": "confirmed",
                        "url": url,
                        "param": key,
                        "title": "Error response exposes internals (%s)" % leak,
                        "detail": "A malformed value produced an error page that shows internal details.",
                        "evidence": label(url, key) + " -> status %d with %s" % (res["status"], leak),
                    }
                )
        return
    if signature:
        if baseline is None:
            baseline = client.get(with_param(url, key, "1"))
        if not baseline["error"]:
            baseline_sql = first_match(patterns.SQL_ERRORS, baseline["body"])
            if not baseline_sql and baseline["body"] != res["body"]:
                found.append(
                    {
                        "kind": "sqli",
                        "severity": "high",
                        "confidence": "confirmed",
                        "url": url,
                        "param": key,
                        "title": "Parameter \"%s\" triggers a %s error" % (key, signature),
                        "detail": "A single quote in the parameter produced database error text, so the value reaches a query unescaped.",
                        "evidence": label(url, key) + " with a single quote -> " + signature + " error text",
                    }
                )


def probe_traversal(client, url, key, stats, found):
    baseline = client.get(with_param(url, key, "index"))
    if baseline["error"]:
        return
    baseline_body = baseline["body"]
    if any(rx.search(baseline_body) for rx in patterns.TRAVERSAL_SIGNATURES):
        return
    for payload in patterns.TRAVERSAL_PAYLOADS:
        res = client.get(with_param(url, key, payload))
        stats["traversal"] += 1
        if res["error"] or res["status"] != 200:
            continue
        if res["body"] == baseline_body:
            continue
        if any(rx.search(res["body"]) for rx in patterns.TRAVERSAL_SIGNATURES):
            found.append(
                {
                    "kind": "traversal",
                    "severity": "critical",
                    "confidence": "confirmed",
                    "url": url,
                    "param": key,
                    "title": "Parameter \"%s\" allows path traversal" % key,
                    "detail": "A ../ payload changed the response to include the content of a system file.",
                    "evidence": label(url, key) + " with a ../ path -> system file content (content not stored)",
                }
            )
            return


def probe_redirect(client, url, key, stats, found):
    res = client.get(with_param(url, key, "https://evil.example.test"))
    stats["redirect"] += 1
    if res["error"] or not 300 <= res["status"] < 400:
        return
    location = res["headers"].get("location", "")
    if urlparse(location).hostname == "evil.example.test":
        found.append(
            {
                "kind": "redirect",
                "severity": "medium",
                "confidence": "confirmed",
                "url": url,
                "param": key,
                "title": "Parameter \"%s\" redirects to any address" % key,
                "detail": "The app redirected to an outside host given in the URL.",
                "evidence": label(url, key) + " -> %d redirect to an outside host" % res["status"],
            }
        )


def run(client, data, base_url, fingerprint, limits, progress):
    found = []
    stats = {"paths": 0, "xss": 0, "sqli": 0, "traversal": 0, "redirect": 0}
    progress("probe", 70, "Checking for exposed files")
    sensitive_paths(client, fingerprint, stats, found)
    targets = build_targets(data, limits)
    progress("probe", 80, "Probing %d parameter(s)" % len(targets))
    for url, key, is_html in targets:
        if client.exhausted():
            break
        if is_html:
            probe_xss(client, url, key, stats, found)
        probe_sqli(client, url, key, stats, found)
        if key.lower() in patterns.PATH_PARAMS:
            probe_traversal(client, url, key, stats, found)
        if key.lower() in patterns.REDIRECT_PARAMS:
            probe_redirect(client, url, key, stats, found)
    stats["targets"] = len(targets)
    progress("probe", 95, "Probes finished: %d finding(s)" % len(found))
    return found, stats