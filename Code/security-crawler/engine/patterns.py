"""Regexes and signatures shared by the crawler and the probes."""
import re

SKIP_EXT = re.compile(
    r"\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|css|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|ogg|pdf|zip|gz|tar|map|wasm)$",
    re.I,
)

JS_SKIP = re.compile(r"/@vite|/@react-refresh|/@fs/|/@id/|/node_modules/")

# Framework/dev-server paths that are not application API endpoints.
INTERNAL_ENDPOINT_RE = re.compile(
    r"(?:^|/)(?:__nextjs[^/?#]*|_next(?:/|$)|__next(?:/|$)|_nuxt(?:/|$)|__nuxt[^/?#]*|@vite(?:/|$)|@react-refresh(?:/|$)|__webpack_hmr(?:/|$))",
    re.I,
)

JS_URL_RES = [
    re.compile(r"[\"'`](/(?:api|v\d+|rest|graphql|auth|users?|admin)[A-Za-z0-9_\-./]*)[\"'`]"),
    re.compile(r"(?:fetch|axios(?:\.\w+)?|\.(?:get|post|put|patch|delete|request))\(\s*[\"'`](/[A-Za-z0-9_\-./]{1,120})"),
    re.compile(r"\$\{[^}]{1,60}\}(/[A-Za-z0-9_\-./]{1,100})"),
    re.compile(r"[\"'`](https?://(?:localhost|127\.0\.0\.1)(?::\d+)?/[A-Za-z0-9_\-./]{1,100})[\"'`]"),
]

JS_IMPORT_RES = [
    re.compile(r"from\s*[\"'](/[^\"']+)[\"']"),
    re.compile(r"import\(\s*[\"'](/[^\"']+)[\"']"),
    re.compile(r"^import\s*[\"'](/[^\"']+)[\"']", re.M),
]

SQL_ERRORS = [
    ("PHP PDO", re.compile(r"SQLSTATE\[")),
    ("MySQL", re.compile(r"You have an error in your SQL syntax|mysql_fetch|MySQLSyntaxErrorException", re.I)),
    ("PostgreSQL", re.compile(r"syntax error at or near|unterminated quoted string|PG::SyntaxError|psycopg2\.errors", re.I)),
    ("SQLite", re.compile(r"SQLITE_ERROR|sqlite3\.OperationalError|unrecognized token", re.I)),
    ("SQL Server", re.compile(r"Unclosed quotation mark|Incorrect syntax near", re.I)),
    ("Oracle", re.compile(r"ORA-\d{5}")),
]

# ORM validation errors such as Prisma's "Invalid `prisma..." or Mongo CastError
# are often caused by ordinary malformed input (for example an invalid id), not SQL injection.
ORM_ERRORS = [
    ("MongoDB", re.compile(r"MongoServerError|MongoError|CastError", re.I)),
    ("Prisma", re.compile(r"PrismaClientKnownRequestError|Invalid `prisma", re.I)),
]

STACK_LEAKS = [
    ("JavaScript stack trace", re.compile(r"\bat\s+[\w.<>$ ]+\s+\([^)\n]*:\d+:\d+\)")),
    ("node_modules path", re.compile(r"node_modules[\\/]")),
    ("Python traceback", re.compile(r"Traceback \(most recent call last\)")),
    ("PHP or Laravel trace", re.compile(r"Whoops!|Illuminate\\|Stack trace:", re.I)),
]

TRAVERSAL_SIGNATURES = [
    re.compile(r"root:[^:\n]*:0:0:"),
    re.compile(r"(?m)^\[(?:fonts|extensions)\]\s*$", re.I),
]

TRAVERSAL_PAYLOADS = [
    "../../../../../../etc/passwd",
    "..\\..\\..\\..\\..\\windows\\win.ini",
]

PATH_PARAMS = {
    "file", "path", "page", "template", "doc", "document", "dir", "folder",
    "include", "download", "filename", "view", "load", "read",
}

REDIRECT_PARAMS = {
    "url", "next", "redirect", "redirect_uri", "return", "returnurl", "return_to",
    "to", "continue", "dest", "destination", "callback", "callbackurl", "goto", "target",
}

ENV_LINE = r"^[A-Z][A-Z0-9_]{2,}\s*="
SQL_DUMP = r"(?:CREATE TABLE|INSERT INTO)"
API_DOC = r"\"(?:swagger|openapi)\""

SENSITIVE_RAW = [
    ("/.env.production", ENV_LINE, "critical", "Production env file", False),
    ("/.env.development", ENV_LINE, "high", "Development env file", False),
    ("/.svn/entries", r"^\d+\s", "high", "Subversion metadata", False),
    ("/.DS_Store", r"Bud1", "low", "macOS folder index", False),
    ("/.npmrc", r"(?:_authToken|registry=)", "high", "npm config with possible token", False),
    ("/docker-compose.yml", r"services:", "medium", "Docker compose file", False),
    ("/composer.json", r"\"require\"", "low", "Composer manifest", False),
    ("/package.json", r"\"(?:dependencies|devDependencies|scripts)\"", "low", "Package manifest", False),
    ("/serviceAccountKey.json", r"\"private_key\"", "critical", "Service account key", False),
    ("/firebase-service-account.json", r"\"private_key\"", "critical", "Firebase service account key", False),
    ("/id_rsa", r"BEGIN (?:RSA |OPENSSH )?PRIVATE KEY", "critical", "SSH private key", False),
    ("/backup.sql", SQL_DUMP, "critical", "SQL backup", False),
    ("/dump.sql", SQL_DUMP, "critical", "SQL dump", False),
    ("/db.sql", SQL_DUMP, "critical", "SQL dump", False),
    ("/backup.zip", r"^PK", "high", "Backup archive", False),
    ("/db.sqlite", r"^SQLite format 3", "critical", "SQLite database", False),
    ("/database.sqlite", r"^SQLite format 3", "critical", "SQLite database", False),
    ("/phpinfo.php", r"phpinfo\(\)|PHP Version", "medium", "phpinfo page", True),
    ("/server-status", r"Apache Server Status", "medium", "Apache status page", True),
    ("/actuator/env", r"\"propertySources\"", "high", "Spring actuator environment", False),
    ("/metrics", r"^# HELP ", "low", "Prometheus metrics", False),
    ("/swagger.json", API_DOC, "low", "API documentation", False),
    ("/openapi.json", API_DOC, "low", "API documentation", False),
    ("/api-docs", API_DOC, "low", "API documentation", False),
    ("/v3/api-docs", API_DOC, "low", "API documentation", False),
    ("/swagger-ui/", r"swagger-ui", "low", "Swagger UI", True),
]

SENSITIVE = [
    (path, re.compile(rx, re.M), severity, title, html_ok)
    for path, rx, severity, title, html_ok in SENSITIVE_RAW
]