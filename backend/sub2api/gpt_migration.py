"""Admin migration transport. Authentication belongs to routes.handle_login.

Only the engine owns tasks, browser sessions, files and JSON conversion. Never
apply login-start defaults or mirror migration data to the activity log.
"""

from __future__ import annotations

import json
import re
from http.client import HTTPException
from typing import Any
from urllib.parse import urlsplit

from . import login_proxy

PREFIX = "/api/sub2api/login/migration/"
MAX_ACCOUNTS = 100
MAX_FILES = 20
MAX_FILE_BYTES = 1024 * 1024
MAX_TOTAL_BYTES = 2 * 1024 * 1024

_GET = ("capabilities", "state", "files", "frame")
_POST = {
    "vault/add": {"accounts"},
    "export": {"emails", "mode", "split", "slots", "importToSub2"},
    "codex": {"email", "url"},
    "rotate-2fa": {"accounts", "slots", "logoutOthers"},
    "phone": {"email", "smsLinks"},
    "cancel": {"taskId"},
    "pause": {"taskId"},
    "resume": {"taskId"},
    "browser/input": {"taskId", "kind"},
    "browser/nav": {"taskId", "action"},
    "convert": {"files"},
    "convert/import": {"conversionId"},
    "convert/download": {"conversionId"},
    "files/download": {"name"},
    "files/delete": {"names"},
}
_ROUTES = {PREFIX + name: ("GET", name) for name in _GET}
_ROUTES.update({PREFIX + name: ("POST", name) for name in _POST})
_TIMEOUTS = {"state": 8, "frame": 8, "browser/nav": 30, "convert/import": 90}
_DEVICE = re.compile(r"CON|PRN|AUX|NUL|(?:COM|LPT)[0-9¹²³]", re.IGNORECASE)
_KEYS = ("Enter", "Tab", "Space", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown",
         "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown")


def handles(path: str) -> bool:
    return isinstance(path, str) and path in _ROUTES


class _TooLarge(ValueError):
    pass


def _require(valid: bool) -> None:
    if not valid:
        raise ValueError


def _limit(size: int, maximum: int) -> None:
    if size > maximum:
        raise _TooLarge


def _fields(data: Any, required: set[str], optional: set[str] | None = None) -> None:
    _require(isinstance(data, dict) and required <= data.keys() <= required | (optional or set()))


def _items(value: Any, maximum: int) -> list:
    _require(isinstance(value, list) and len(value) > 0)
    _limit(len(value), maximum)
    return value


def _text(value: Any, maximum: int, *, allow_spaces: bool = False) -> int:
    _require(isinstance(value, str))
    _limit(len(value), maximum)
    size = len(value.encode("utf-8"))
    _limit(size, maximum)
    _require(bool(value if allow_spaces else value.strip()) and "\x00" not in value)
    return size


def _identifier(value: Any) -> None:
    _text(value, 128)
    _require(re.fullmatch(r"[a-zA-Z0-9_-]+", value) is not None)


def _email(value: Any) -> None:
    _text(value, 254)
    _require(".." not in value and re.fullmatch(
        r"[a-z0-9_+.%~-]+@[a-z0-9.-]+\.[a-z0-9-]+", value, re.ASCII | re.IGNORECASE,
    ) is not None)


def _url(value: Any, *, https_only: bool = False) -> None:
    _text(value, 8192)
    _require(not re.search(r"[\s\x00-\x1f\x7f\\]", value))
    # The standard URL parser caches inputs; keep authorization queries out of it.
    url = urlsplit(value.partition("?")[0].partition("#")[0])
    _require(url.scheme in ("http", "https") and bool(url.hostname) and url.username is None)
    _require(not https_only or url.scheme == "https")
    _require(url.port != 0)  # Also rejects invalid or out-of-range ports.


def _filename(name: Any) -> None:
    # Apply Windows rules on every host, including devices with extra extensions.
    # Directory ownership, the export prefix and link checks belong to the engine.
    _text(name, 200)
    _require(re.fullmatch(r"[\w-][\w.@+() -]*\.[jJ][sS][oO][nN]", name) is not None)
    _require(".." not in name and not _DEVICE.fullmatch(name.partition(".")[0].rstrip()))


def _conversion(files: Any) -> None:
    total = 0
    for item in _items(files, MAX_FILES):
        _fields(item, {"name", "content"})
        _filename(item["name"])
        # Only the engine parses the JSON text and checks its schema.
        total += _text(item["content"], MAX_FILE_BYTES)
        _limit(total, MAX_TOTAL_BYTES)


def _browser_input(data: dict[str, Any]) -> None:
    base = _POST["browser/input"]
    kind = data.get("kind")
    if kind == "click":
        _fields(data, base | {"x", "y"})
    elif kind == "wheel":
        _fields(data, base, {"x", "y", "deltaX", "deltaY"})
        _require(("x" in data) == ("y" in data) and ("deltaX" in data or "deltaY" in data))
    elif kind == "type":
        _fields(data, base | {"text"})
        _text(data["text"], 4096, allow_spaces=True)
    elif kind == "key":
        _fields(data, base | {"key"})
        _text(data["key"], 64)
        _require(data["key"] in _KEYS)
    else:
        raise ValueError
    for field in ("x", "y", "deltaX", "deltaY"):
        if field in data:
            value = data[field]
            minimum = 0 if field in ("x", "y") else -16384
            _require(type(value) in (int, float) and minimum <= value <= 16384)


def _post(name: str, data: Any) -> None:
    if name == "browser/input":
        _require(isinstance(data, dict))
        _browser_input(data)
    else:
        _fields(data, _POST[name])
    if "taskId" in data:
        _identifier(data["taskId"])
    if "conversionId" in data:
        _identifier(data["conversionId"])
    if "slots" in data:
        _require(type(data["slots"]) is int and 1 <= data["slots"] <= 5)
    if "email" in data:
        _email(data["email"])
    if "accounts" in data:
        for account in _items(data["accounts"], MAX_ACCOUNTS):
            _fields(account, {"email"}, {"password", "twofaSecret"})
            _email(account["email"])
            if "password" in account:
                _text(account["password"], 1024, allow_spaces=True)
            if "twofaSecret" in account:
                _text(account["twofaSecret"], 512)

    if name == "export":
        _require(data["importToSub2"] is False)
        _require(data["mode"] in ("oauth", "session") and data["split"] in ("merged", "single"))
        for email in _items(data["emails"], MAX_ACCOUNTS):
            _email(email)
    elif name == "rotate-2fa":
        _require(data["logoutOthers"] is False)
    elif name == "codex":
        _url(data["url"], https_only=True)
    elif name == "phone":
        _text(data["smsLinks"], 16384)
        for link in _items(data["smsLinks"].split(), 20):
            _url(link)
            _require(urlsplit(link).scheme == "https")
    elif name == "browser/nav":
        _require(data["action"] in ("back", "forward", "reload"))
    elif name == "convert":
        _conversion(data["files"])
    elif name == "files/download":
        _filename(data["name"])
    elif name == "files/delete":
        for filename in _items(data["names"], 100):
            _filename(filename)
        _require(len({item.casefold() for item in data["names"]}) == len(data["names"]))

    # Match the serialized envelope limits of migrationApi.readJson. Escaping can
    # expand otherwise valid strings; never parse or normalize the file contents.
    maximum = 4 * 1024 * 1024 if name == "convert" else 256 * 1024
    _limit(len(json.dumps(data, ensure_ascii=False).encode("utf-8")), maximum)


def _get(name: str, query: Any) -> None:
    if name in ("capabilities", "files"):
        _require(query is None or query == {})
        return
    _fields(query, {"taskId"})
    values = query["taskId"]
    # login_proxy._request flattens parse_qs values by taking the last one.
    _require(isinstance(values, list) and len(values) == 1)
    _identifier(values[0])


def _error(status: int, message: str) -> dict[str, Any]:
    return {"ok": False, "engine_status": status, "error": message}


def _pick(data: Any, *keys: str) -> dict[str, Any]:
    """Only expose named scalar leaves. Never pass an unreviewed subtree."""
    _require(isinstance(data, dict))
    return {k: data[k] for k in keys if k in data and type(data[k]) in (str, int, float, bool, type(None))}


def _public_result(name: str, data: dict[str, Any]) -> dict[str, Any]:
    if name in ("convert/download", "files/download"):
        _filename(data.get("name"))
        _require(data.get("mime") == "application/json")
        _text(data.get("content"), login_proxy.MAX_RESPONSE_BYTES)
        return _pick(data, "name", "mime", "content")
    if name == "frame":
        return _pick(data, "image", "mime", "width", "height", "url")
    if name in ("browser/input", "browser/nav"):
        return _pick(data, "url", "taskId")
    if name == "capabilities":
        result = _pick(data, "busy")
        if "features" in data:
            result["features"] = _pick(data["features"], "vaultAdd", "export", "codex", "rotate2fa",
                                       "phone", "browser", "convert", "files")
        return result
    if name == "files":
        files = data.get("files")
        _require(isinstance(files, list))
        rows = [_pick(file, "name", "size", "modifiedAt") for file in files]
        for row in rows:
            _filename(row.get("name"))
        return {"files": rows}
    if name == "files/delete":
        result = {}
        for key in ("deleted", "failed"):
            if key in data:
                _require(isinstance(data[key], list))
                for filename in data[key]:
                    _filename(filename)
                result[key] = data[key]
        return result
    if name == "convert":
        result = _pick(data, "conversionId")
        if "preview" in data:
            preview = data["preview"]
            result["preview"] = _pick(preview, "count")
            _require(isinstance(preview.get("accounts"), list))
            result["preview"]["accounts"] = [_pick(row, "name", "email", "type") for row in preview["accounts"]]
        return result
    if name == "convert/import":
        return _pick(data, "converted", "total", "succeeded", "failed", "deduped")
    if name == "vault/add":
        return _pick(data, "added")

    result = _pick(data, "taskId")
    if "task" in data:
        result["task"] = _pick(data["task"], "id", "kind", "status")
    if name == "state":
        result["state"] = _pick(
            data.get("state"), "total", "completed", "succeeded", "failed", "active", "paused",
            "startedAt", "finishedAt", "fileCount", "browserOpen", "canPause", "canResume", "canCancel",
        )
        _require(isinstance(data.get("lines"), list))
        result["lines"] = [_pick(line, "t", "msg", "source") for line in data["lines"]]
    return result


def _response(name: str, status: int, parsed: Any, raw: str) -> dict[str, Any]:
    # _request reads one extra byte. Check this before interpreting a truncated
    # body as malformed JSON, even when its prefix happened to parse.
    if status == 413 or len(raw.encode("utf-8")) > login_proxy.MAX_RESPONSE_BYTES:
        return _error(413, "迁移请求或响应超过大小限制")
    if not isinstance(parsed, dict):
        return _error(502, "登录引擎响应格式无效")
    if not 200 <= status < 300 or parsed.get("ok") is not True:
        message = {
            409: "任务或文件状态已变化，请刷新后核对",
            410: "转换结果已过期，请重新预览",
            501: "当前登录引擎未开放此功能",
        }.get(status, "登录引擎未完成迁移请求")
        return _error(status if 400 <= status <= 599 else 502, message)

    try:
        result = _public_result(name, parsed)
    except _TooLarge:
        return _error(413, "迁移响应超过大小限制")
    except ValueError:
        return _error(502, "登录引擎响应格式无效")
    return {**result, "ok": True, "engine_status": status}


def proxy_request(
    path: str,
    *,
    method: str,
    payload: dict[str, Any] | None = None,
    query: dict[str, list[str]] | None = None,
    sub2api_config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if not handles(path):
        return _error(404, "未知迁移接口")
    expected, name = _ROUTES[path]
    if method != expected:
        return _error(405, "迁移接口不支持该请求方法")
    try:
        if method == "GET":
            _require(payload is None or payload == {})
            _get(name, query)
        else:
            _require(query is None or query == {})
            _post(name, payload)
    except _TooLarge:
        return _error(413, "迁移请求超过数量或大小限制")
    except ValueError:
        return _error(400, "迁移请求字段缺失或无效")

    try:
        status, parsed, raw = login_proxy._request(
            method, "/api/migration/" + name,
            payload=payload if method == "POST" else None,
            query=query if method == "GET" else None,
            timeout=_TIMEOUTS.get(name, login_proxy.TIMEOUT_SECONDS),
            connection=login_proxy._connection_payload(sub2api_config),
        )
    except (login_proxy.EngineUnavailable, OSError, HTTPException):
        return _error(502, "登录引擎不可用或响应超时")
    except (ValueError, RecursionError):
        return _error(502, "登录引擎响应格式无效")
    return _response(name, status, parsed, raw)
