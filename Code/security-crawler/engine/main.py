"""Security crawler engine.

Protocol: one JSON object per line on stdin (requests) and stdout (responses).
Standard output is reserved for protocol messages. Diagnostics go to stderr.
"""
import json
import sys
import time
import traceback
from urllib.parse import urlparse

VERSION = "0.1.0"

PROTO = sys.stdout
sys.stdout = sys.stderr

DEFAULT_LIMITS = {
    "maxRequests": 360,
    "maxPages": 40,
    "maxDepth": 3,
    "maxJs": 30,
    "maxEndpoints": 60,
    "maxTargets": 24,
    "timeSec": 75,
    "requestTimeout": 6,
}

LOAD_ERROR = None
try:
    import crawler
    import probes
    from http_client import Client
except Exception as exc:
    LOAD_ERROR = exc


def emit(message):
    PROTO.write(json.dumps(message, ensure_ascii=True, separators=(",", ":")) + "\n")
    PROTO.flush()


def configure_streams():
    for stream in (sys.stdin, PROTO, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except Exception:
            pass
    try:
        PROTO.reconfigure(newline="\n")
    except Exception:
        pass


def merge_limits(custom):
    limits = dict(DEFAULT_LIMITS)
    if isinstance(custom, dict):
        for key, value in custom.items():
            if key in limits and isinstance(value, (int, float)) and value > 0:
                limits[key] = value
    limits["maxRequests"] = int(min(limits["maxRequests"], 800))
    limits["timeSec"] = min(limits["timeSec"], 180)
    return limits


def op_ping(payload, progress):
    return {"pong": True, "version": VERSION}


def op_crawl(payload, progress):
    base_url = str(payload.get("baseUrl") or "")
    parsed = urlparse(base_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("The target URL is not valid.")
    base_origin = "%s://%s" % (parsed.scheme, parsed.netloc)
    allowed = [
        item
        for item in (payload.get("allowedOrigins") or [])
        if isinstance(item, str) and item.startswith(("http://", "https://"))
    ]
    if base_origin not in allowed:
        allowed.append(base_origin)
    limits = merge_limits(payload.get("limits"))
    started = time.time()
    client = Client(
        allowed,
        int(limits["maxRequests"] * 0.65),
        limits["requestTimeout"],
        started + limits["timeSec"] * 0.6,
    )
    data, fingerprint = crawler.crawl(client, base_url, limits, progress)
    client.max_requests = limits["maxRequests"]
    client.deadline = started + limits["timeSec"]
    found, stats = probes.run(client, data, base_url, fingerprint, limits, progress)
    stats["pages"] = len(data["pages"])
    return {
        "baseUrl": base_url,
        "origins": sorted(allowed),
        "spa": data["spa"],
        "pages": data["pages"],
        "forms": data["forms"],
        "scripts": data["scripts"],
        "unsafeLinks": data["unsafeLinks"],
        "cookies": data["cookies"],
        "headers": data["headers"],
        "params": data["params"],
        "endpoints": data["endpoints"],
        "jsFiles": data["jsFiles"],
        "devMarkers": data.get("devMarkers", []),
        "probes": found,
        "stats": stats,
        "requests": client.count,
        "durationMs": int((time.time() - started) * 1000),
        "truncated": client.count >= client.max_requests or time.time() >= client.deadline,
        "version": VERSION,
    }


OPERATIONS = {
    "ping": op_ping,
    "crawl": op_crawl,
}


def handle(message):
    request_id = message.get("requestId")
    if message.get("type") != "request" or not isinstance(request_id, str):
        emit({"type": "error", "requestId": None, "code": "INVALID_REQUEST", "message": "The request is not valid."})
        return
    operation = OPERATIONS.get(message.get("operation"))
    payload = message.get("payload")
    if operation is None or not isinstance(payload, dict):
        emit({"type": "error", "requestId": request_id, "code": "INVALID_REQUEST", "message": "The operation is not supported."})
        return

    def progress(stage, percent, text):
        emit({"type": "progress", "requestId": request_id, "stage": stage, "percent": percent, "message": text})

    try:
        result = operation(payload, progress)
        emit({"type": "result", "requestId": request_id, "status": "completed", "payload": result})
    except Exception as exc:
        traceback.print_exc()
        emit({"type": "error", "requestId": request_id, "code": "INTERNAL_ERROR", "message": ("The crawl failed: " + str(exc))[:300]})


def main():
    configure_streams()
    if LOAD_ERROR is not None:
        traceback.print_exception(type(LOAD_ERROR), LOAD_ERROR, LOAD_ERROR.__traceback__)
        emit({"type": "ready", "ok": False, "code": "ENGINE_LOAD_ERROR", "message": "The crawler files could not be loaded: " + str(LOAD_ERROR)[:300]})
        return 1
    emit({"type": "ready", "ok": True, "version": VERSION, "python": sys.version.split()[0]})
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            emit({"type": "error", "requestId": None, "code": "INVALID_REQUEST", "message": "The request is not valid JSON."})
            continue
        if not isinstance(message, dict):
            emit({"type": "error", "requestId": None, "code": "INVALID_REQUEST", "message": "The request is not valid."})
            continue
        handle(message)
    return 0


if __name__ == "__main__":
    sys.exit(main())