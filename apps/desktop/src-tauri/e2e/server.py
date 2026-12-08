"""Сервер страницы проверки клиента в WebView2 (run.ps1).

Отдаёт тестовую «веб-клиент» страницу (app/) по адресу
http://127.0.0.1:8765/app/ — его клиент открывает как свой инстанс
(config.toml, [instance] app_url) — и localforage из node_modules. Страница
присылает ход проверки на /log и итог на /result (result.json рядом с
сервером).

Для избранных GIF — GIF, страница с ней в og:image, страница без GIF,
/.well-known/stoat с адресом API и сам API отправки сообщений: отправленное
отдаёт /e2e/sent. Для надёжной загрузки истории — API истории канала: канал
E2ESTALL… в первый раз не отвечает, E2ELIMIT… в первый раз отвечает 429;
сколько было запросов к каналу, отдаёт /e2e/history.

    python server.py <папка для result.json и server.log>
"""

import json
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = 8765
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE
THEME_CSS = Path(sys.argv[2]) if len(sys.argv) > 2 else None

FILES = {
    "/app/": (HERE / "app" / "index.html", "text/html; charset=utf-8"),
    "/app/test.js": (HERE / "app" / "test.js", "text/javascript; charset=utf-8"),
    "/app/sw.js": (HERE / "app" / "sw.js", "text/javascript; charset=utf-8"),
    "/e2e/translator.js": (HERE.parents[3] / "plugins" / "translator" / "main.js", "text/javascript; charset=utf-8"),
    # значок роли 40×32, как картинка autumn с тегом icons
    "/icons/e2e-wide": (HERE / "app" / "wide-icon.svg", "image/svg+xml"),
    # GIF 60×40 из трёх кадров
    "/e2e/cat.gif": (HERE / "app" / "cat.gif", "image/gif"),
    "/app/localforage.js": (
        HERE / "node_modules" / "localforage" / "dist" / "localforage.js",
        "text/javascript; charset=utf-8",
    ),
}


# страница с GIF в теге Open Graph, как у Tenor и Giphy
PAGES = {
    "/e2e/page": '<html><head><meta property="og:title" content="Кот">'
    '<meta property="og:image" content="/e2e/cat.gif"></head><body>кот</body></html>',
    "/e2e/plain": "<html><head><title>Без GIF</title></head><body>текст</body></html>",
}
# отправленные сообщения: путь, тело и заголовки сессии
SENT: list[dict] = []
# тела запросов входа (POST /auth/session/login)
LOGINS: list[dict] = []
# запросы истории (GET /api/channels/<id>/messages): канал → сколько было
HISTORY: dict[str, int] = {}
HISTORY_PATH = re.compile(r"/api/channels/([0-9A-Za-z]+)/messages")
# Поддельное состояние штатного Stoat sync store `favourites` для GIF E2E.
SYNC_TIMESTAMP = 1
SYNC_DATA: dict = {
    "gifs": [
        {
            "url": "https://account.example/favorite-cat",
            "name": "Official account caption",
            "preview": "http://127.0.0.1:8765/e2e/cat.gif",
            "favouritedAt": "2026-11-01T00:00:00.000Z",
            "image": True,
        }
    ],
    "emojis": {
        "favourites": [{"id": "thumbsup", "favouritedAt": "2026-11-01T00:00:00.000Z"}],
        "usageMap": {},
    },
}
SYNC_READS = 0
SYNC_ATTEMPTS: list[dict] = []
SYNC_WRITES: list[dict] = []
SYNC_FAIL_NEXT_WRITE = False
SYNC_CONFLICT_NEXT_WRITE = False
# ответ на запрос, который повис: клиент через 5 с отправляет его ещё раз
STALL_SECONDS = 20
# через сколько мс освободится корзина после 429
RESET_AFTER_MS = 700


def log(line: str) -> None:
    print(line, flush=True)
    with open(OUT / "server.log", "a", encoding="utf-8") as file:
        file.write(line + "\n")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/app":
            self.send_response(301)
            self.send_header("Location", "/app/")
            self.end_headers()
            return
        if path == "/e2e/negotiated.gif":
            # как media1.tenor.com/m/… и Giphy: переходу по ссылке — страница,
            # картинке на странице — сам файл
            if "text/html" in self.headers.get("Accept", ""):
                self.reply(PAGES["/e2e/plain"].encode("utf-8"), "text/html; charset=utf-8")
            else:
                self.reply((HERE / "app" / "cat.gif").read_bytes(), "image/gif")
            return
        if path in PAGES:
            self.reply(PAGES[path].encode("utf-8"), "text/html; charset=utf-8")
            return
        if path == "/.well-known/stoat":
            api = f"http://127.0.0.1:{PORT}/api"
            self.reply(json.dumps({"api": api}).encode("utf-8"), "application/json")
            return
        if path == "/e2e/sent":
            self.reply(json.dumps(SENT).encode("utf-8"), "application/json")
            return
        if path == "/e2e/logins":
            self.reply(json.dumps(LOGINS).encode("utf-8"), "application/json")
            return
        if path == "/e2e/history":
            self.reply(json.dumps(HISTORY).encode("utf-8"), "application/json")
            return
        if path == "/e2e/favourites":
            self.reply(
                json.dumps(
                    {
                        "timestamp": SYNC_TIMESTAMP,
                        "data": SYNC_DATA,
                        "reads": SYNC_READS,
                        "attempts": SYNC_ATTEMPTS,
                        "writes": SYNC_WRITES,
                    }
                ).encode("utf-8"),
                "application/json",
            )
            return
        if path == "/e2e/mint-switch.css":
            if THEME_CSS is None or not THEME_CSS.is_file():
                self.send_error(404)
                return
            self.reply(THEME_CSS.read_bytes(), "text/css; charset=utf-8")
            return
        if path == "/e2e/theme-provenance.json":
            provenance = OUT / "theme-provenance.json"
            if not provenance.is_file():
                self.send_error(404)
                return
            self.reply(provenance.read_bytes(), "application/json; charset=utf-8")
            return
        history = HISTORY_PATH.fullmatch(path)
        if history:
            self.history(history.group(1))
            return
        entry = FILES.get(path)
        if entry is None:
            self.send_error(404)
            return
        file, content_type = entry
        self.reply(file.read_bytes(), content_type)

    def history(self, channel: str) -> None:
        count = HISTORY.get(channel, 0) + 1
        HISTORY[channel] = count
        if channel.startswith("E2ESTALL") and count == 1:
            # повисший запрос: клиент не ждёт его и отправляет запрос ещё раз
            time.sleep(STALL_SECONDS)
            self.close_connection = True
            return
        if channel.startswith("E2ELIMIT") and count == 1:
            # как ограничение частоты Stoat: заголовок и retry_after в теле
            body = json.dumps({"retry_after": RESET_AFTER_MS}).encode("utf-8")
            self.send_response(429)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-RateLimit-Reset-After", str(RESET_AFTER_MS))
            self.end_headers()
            self.wfile.write(body)
            return
        reply = {"messages": [], "users": [], "request": count}
        self.reply(json.dumps(reply).encode("utf-8"), "application/json")

    def reply(self, body: bytes, content_type: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        global SYNC_DATA, SYNC_TIMESTAMP, SYNC_READS, SYNC_FAIL_NEXT_WRITE, SYNC_CONFLICT_NEXT_WRITE
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length).decode("utf-8")
        if self.path == "/log":
            log(f"[page] {body}")
        elif self.path == "/result":
            (OUT / "result.json").write_text(body, encoding="utf-8")
            log("[page] итог записан")
        elif self.path == "/api/auth/session/login":
            LOGINS.append(json.loads(body))
            reply = {"result": "Success", "_id": "01J2E2E0000000000000SESS01", "token": "e2e-token"}
            self.reply(json.dumps(reply).encode("utf-8"), "application/json")
            return
        elif self.path == "/e2e/favourites/fail-next":
            SYNC_FAIL_NEXT_WRITE = True
            self.reply(b"{}", "application/json")
            return
        elif self.path == "/e2e/favourites/conflict-next":
            SYNC_CONFLICT_NEXT_WRITE = True
            self.reply(b"{}", "application/json")
            return
        elif self.path == "/api/sync/settings/fetch":
            if self.headers.get("X-Session-Token") != "e2e-session":
                self.reply(b'{"type":"Unauthenticated"}', "application/json", 401)
                return
            SYNC_READS += 1
            request = json.loads(body)
            keys = request.get("keys", [])
            result = {
                key: [SYNC_TIMESTAMP, json.dumps(SYNC_DATA, separators=(",", ":"))]
                for key in keys
                if key == "favourites"
            }
            self.reply(json.dumps(result).encode("utf-8"), "application/json")
            return
        elif urlsplit(self.path).path == "/api/sync/settings/set":
            payload = json.loads(body)
            query = parse_qs(urlsplit(self.path).query)
            raw_timestamp = query.get("timestamp", [None])[0]
            # Stoat's set route deserializes the body as HashMap<String, String>;
            # timestamp is a query option, not a body field. Keep the mock strict
            # so a client regression gets the same 422 as the real API.
            if (
                not isinstance(payload, dict)
                or "timestamp" in payload
                or any(not isinstance(value, str) for value in payload.values())
                or raw_timestamp is None
            ):
                self.reply(b'{"type":"InvalidOperation"}', "application/json", 422)
                return
            try:
                timestamp = int(raw_timestamp)
            except ValueError:
                self.reply(b'{"type":"InvalidOperation"}', "application/json", 422)
                return
            if "favourites" not in payload:
                self.reply(b'{"type":"InvalidOperation"}', "application/json", 422)
                return
            token = self.headers.get("X-Session-Token")
            attempt = {
                "timestamp": timestamp,
                "token": token,
                "idempotency": self.headers.get("Idempotency-Key"),
                "bodyKeys": list(payload),
                "timestampInBody": "timestamp" in payload,
            }
            SYNC_ATTEMPTS.append(attempt)
            if token != "e2e-session":
                attempt["status"] = 401
                self.reply(b'{"type":"Unauthenticated"}', "application/json", 401)
                return
            if SYNC_FAIL_NEXT_WRITE:
                SYNC_FAIL_NEXT_WRITE = False
                attempt["status"] = 500
                self.reply(b'{"type":"InternalError"}', "application/json", 500)
                return
            if SYNC_CONFLICT_NEXT_WRITE:
                SYNC_CONFLICT_NEXT_WRITE = False
                if not any(item.get("id") == "star_struck" for item in SYNC_DATA["emojis"]["favourites"]):
                    SYNC_DATA["emojis"]["favourites"].append(
                        {"id": "star_struck", "favouritedAt": "2026-11-10T00:00:00.000Z"}
                    )
                SYNC_TIMESTAMP = max(SYNC_TIMESTAMP, timestamp) + 1
                attempt["status"] = 409
                self.reply(b'{"type":"Conflict"}', "application/json", 409)
                return
            if timestamp <= SYNC_TIMESTAMP:
                attempt["status"] = 409
                self.reply(b'{"type":"Conflict"}', "application/json", 409)
                return

            data = json.loads(payload["favourites"])
            SYNC_DATA = data
            SYNC_TIMESTAMP = timestamp
            attempt["status"] = 204
            SYNC_WRITES.append(
                {
                    "timestamp": SYNC_TIMESTAMP,
                    "token": token,
                    "idempotency": attempt["idempotency"],
                    "data": json.loads(json.dumps(data)),
                }
            )
            self.send_response(204)
            self.end_headers()
            return
        elif self.path.startswith("/api/channels/") and self.path.endswith("/messages"):
            SENT.append(
                {
                    "path": self.path,
                    "body": json.loads(body),
                    "token": self.headers.get("X-Session-Token"),
                    "idempotency": self.headers.get("Idempotency-Key"),
                }
            )
            self.reply(json.dumps({"_id": "01J0000000000000000000SENT"}).encode("utf-8"), "application/json")
            return
        else:
            self.send_error(404)
            return
        self.send_response(204)
        self.end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        log(f"[http] {self.address_string()} {format % args}")


if __name__ == "__main__":
    # консоль Windows по умолчанию в cp1252, а журнал по-русски
    sys.stdout.reconfigure(encoding="utf-8")
    OUT.mkdir(parents=True, exist_ok=True)
    log(f"сервер проверки: http://127.0.0.1:{PORT}/app/")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
