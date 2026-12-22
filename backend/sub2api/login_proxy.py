"""Reverse proxy and log bridge for the external login engine.

The heavy, validated Playwright login state machine runs as a separate Node
service (``login-engine/``, default 127.0.0.1:8787).  This module forwards the
frontend's login requests to that engine using only the standard library and
mirrors the engine's event lines into the local ``activity_logs`` table so the
unified activity panel works across all features.
"""

from __future__ import annotations

import base64
import json
import os
import re
from typing import Any, Callable
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from . import activity, store

DEFAULT_ENGINE_URL = "http://127.0.0.1:8790"
TIMEOUT_SECONDS = 20
MAX_RESPONSE_BYTES = 4 * 1024 * 1024

# Frontend endpoint -> (engine path, HTTP method)
ROUTES: dict[str, tuple[str, str]] = {
    "/api/sub2api/login/start": ("/api/login-import", "POST"),
    "/api/sub2api/login/batch": ("/api/login-import", "POST"),
    "/api/sub2api/login/export": ("/api/sub2api/export", "POST"),
    "/api/sub2api/login/pause": ("/api/sub2api/export/pause", "POST"),
    "/api/sub2api/login/resume": ("/api/sub2api/export/resume", "POST"),
    "/api/sub2api/login/cancel": ("/api/cancel", "POST"),
    "/api/sub2api/login/state": ("/api/state", "GET"),
    "/api/sub2api/login/logs": ("/api/logs", "GET"),
    "/api/sub2api/login/proxy-check": ("/api/proxy/check", "GET"),
    "/api/sub2api/login/status": ("/api/sub2api/status", "GET"),
    "/api/sub2api/login/events": ("/api/sub2api/events", "GET"),
    "/api/sub2api/login/vault": ("/api/vault", "GET"),
    "/api/sub2api/login/vault/delete": ("/api/vault/delete", "POST"),
    # 2026-12-22 · 401 找回改造为登录一键复活：复用引擎既有 revive/quota 能力。
    "/api/sub2api/revive/accounts": ("/api/sub2api/revive/accounts", "GET"),
    "/api/sub2api/revive/one": ("/api/sub2api/revive/one", "POST"),
    "/api/sub2api/revive/batch": ("/api/sub2api/export", "POST"),
}
QUOTA_REFRESH_RE = re.compile(r"^/api/sub2api/accounts/(\d+)/quota/refresh$")
REVIVE_PATHS = frozenset({
    "/api/sub2api/revive/accounts",
    "/api/sub2api/revive/one",
    "/api/sub2api/revive/batch",
})
MAX_REVIVE_EMAILS = 100


class EngineUnavailable(RuntimeError):
    """Raised when the login engine cannot be reached."""


def engine_url() -> str:
    return os.environ.get("TIDEMARK_LOGIN_ENGINE_URL", DEFAULT_ENGINE_URL).rstrip("/")


def handles(path: str) -> bool:
    return path in ROUTES or bool(QUOTA_REFRESH_RE.fullmatch(str(path)))


CONNECTION_HEADER = "X-LDXP-Sub2API-Connection"
SYSTEM_PROXY_HEADER = "X-LDXP-System-Proxy"


def read_system_proxy() -> str:
    """实时读取 WinINET 系统代理（host:port），关闭时返回空串。

    用 Python 标准库 winreg 直接读注册表，不启动子进程，不受执行策略或
    终端环境变量影响；开关梯子后下一次请求立即生效。地址仅走本机回环
    请求头，不落盘、不进日志。
    """
    if os.name != "nt":
        return ""
    try:
        import winreg
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
        ) as key:
            enabled, _ = winreg.QueryValueEx(key, "ProxyEnable")
            if int(enabled) != 1:
                return ""
            raw = str(winreg.QueryValueEx(key, "ProxyServer")[0] or "").strip()
            if not raw:
                return ""
            if "https=" in raw:
                raw = raw.split("https=", 1)[1].split(";", 1)[0].strip()
            elif "http=" in raw:
                raw = raw.split("http=", 1)[1].split(";", 1)[0].strip()
            return raw if re.fullmatch(r"[\w.:-]{3,120}", raw) else ""
    except Exception:
        return ""


def encode_connection(config: dict[str, Any] | None) -> str:
    """Encode the one-shot connection as a header value (never logged, never in URL)."""
    if not isinstance(config, dict) or not config:
        return ""
    raw = json.dumps(config, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")


def _request(
    method: str,
    engine_path: str,
    *,
    payload: dict[str, Any] | None = None,
    query: dict[str, list[str]] | None = None,
    timeout: int = TIMEOUT_SECONDS,
    connection: dict[str, Any] | None = None,
    system_proxy: str | None = None,
) -> tuple[int, Any, str]:
    url = engine_url() + engine_path
    if query:
        flat = {key: values[-1] for key, values in query.items() if values}
        if flat:
            url += "?" + urlencode(flat)
    body = None
    headers = {"Accept": "application/json", "User-Agent": "ldxp-login-proxy/1"}
    encoded = encode_connection(connection)
    if encoded:
        headers[CONNECTION_HEADER] = encoded
    if system_proxy:
        headers[SYSTEM_PROXY_HEADER] = base64.b64encode(system_proxy.encode("utf-8")).decode("ascii")
    if method == "POST":
        body = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = Request(url, data=body, headers=headers, method=method)
    try:
        with urlopen(request, timeout=timeout) as response:
            status = int(getattr(response, "status", 200))
            raw = response.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as exc:
        status = int(exc.code)
        raw = exc.read(MAX_RESPONSE_BYTES + 1)
    except URLError as exc:
        raise EngineUnavailable(f"登录引擎不可用：{str(exc.reason)[:120]}") from exc
    text = raw.decode("utf-8", errors="replace")
    try:
        parsed = json.loads(text)
    except (TypeError, ValueError):
        parsed = None
    return status, parsed, text


# 后端与登录引擎各有自己的 Sub2API 配置：前端「连接设置」只写后端，
# 引擎侧的 settings.json 常常不存在（enabled=false），需要导入的任务会被 409 拒绝。
# 后端通过请求头把已配置好的连接信息交给引擎，仅用于本次请求，不落盘、不进 URL/日志。


def _connection_payload(config: dict[str, Any] | None) -> dict[str, Any] | None:
    """Only forward fields the engine import client needs. Never log or persist them."""
    if not isinstance(config, dict):
        return None
    base_url = str(config.get("base_url") or "").strip()
    admin_key = str(config.get("admin_key") or "").strip()
    if not base_url or not admin_key:
        return None
    result = {
        "enabled": True,
        "baseUrl": base_url,
        "apiKeyStored": admin_key,
        "apiKeyEnv": "",
        "authMode": "admin-key",
    }
    try:
        retries = int(config.get("login_retries", 3))
        result["loginRetries"] = min(max(retries, 1), 10)
    except (TypeError, ValueError):
        result["loginRetries"] = 3
    # 分组与导入策略（与前端「分组与导入」页一一对应）
    mode = str(config.get("import_mode") or "data").strip().lower()
    result["importMode"] = mode if mode in {"data", "codex-session"} else "data"
    proxy_mode = str(config.get("proxy_mode") or "direct").strip().lower()
    result["proxyMode"] = proxy_mode if proxy_mode in {"direct", "bound"} else "direct"
    try:
        result["proxyId"] = max(0, int(config.get("proxy_id") or 0))
    except (TypeError, ValueError):
        result["proxyId"] = 0
    raw_groups = config.get("group_ids")
    groups = raw_groups if isinstance(raw_groups, list) else []
    result["groupIds"] = [
        int(item) for item in groups
        if str(item).strip().isdigit() and int(item) > 0
    ][:100]
    try:
        result["timeoutMs"] = min(max(int(config.get("timeout_ms") or 15000), 1000), 300000)
    except (TypeError, ValueError):
        result["timeoutMs"] = 15000
    result["dedupeOnImport"] = bool(config.get("dedupe_on_import", True))
    result["skipDefaultGroupBind"] = bool(config.get("skip_default_group_bind", False))
    result["keepLocalExport"] = bool(config.get("keep_local_export", True))
    result["autoImportAfter2fa"] = bool(config.get("auto_import_after_2fa", False))
    try:
        result["priority"] = min(max(int(config.get("priority", 1)), 0), 100)
    except (TypeError, ValueError):
        result["priority"] = 1
    try:
        result["concurrency"] = min(max(int(config.get("concurrency", 10)), 1), 100)
    except (TypeError, ValueError):
        result["concurrency"] = 10
    return result


def _normalize_start_payload(path: str, payload: dict[str, Any]) -> dict[str, Any]:
    data = dict(payload or {})
    # 导出路由沿用调用方给的 mode/split/importToSub2，不套登录流水线默认值。
    if path == "/api/sub2api/login/export":
        return data
    # 批量复活固定走「登录 → Codex OAuth → codex-session 原地更新」，
    # 关键参数以路由为准，不采信前端可能带来的覆盖值。
    if path == "/api/sub2api/revive/batch":
        data["revive"] = True
        data["mode"] = "oauth"
        data["importToSub2"] = True
        data["importMode"] = "codex-session"
        data["split"] = "one"
        return data
    # 单账号复活与额度查询不套登录流水线默认值。
    if path == "/api/sub2api/revive/one" or QUOTA_REFRESH_RE.fullmatch(str(path)):
        return data
    # 单账号登录强制只取一个账号
    if path == "/api/sub2api/login/start":
        accounts = data.get("accounts")
        if isinstance(accounts, list) and len(accounts) > 1:
            data["accounts"] = accounts[:1]
        emails = data.get("emails")
        if isinstance(emails, list) and len(emails) > 1:
            data["emails"] = emails[:1]
    # 登录入口统一走"退出其他会话 + OAuth 导入"流水线
    data.setdefault("logoutOthers", True)
    data.setdefault("importToSub2", True)
    # 记录发起页面（单账号/批量），引擎据此标记任务来源，页面间不串任务/日志。
    # 以路由为准，不采信前端自带字段。
    if path in ("/api/sub2api/login/start", "/api/sub2api/login/batch"):
        data["taskMode"] = "login" if path == "/api/sub2api/login/start" else "login-batch"
    return data


def _mirror_logs(
    engine_response: Any,
    *,
    database_factory: Callable[[], Any] | None,
) -> None:
    """Copy engine event lines into local activity_logs (dedup by source+msg)."""
    if database_factory is None or not isinstance(engine_response, dict):
        return
    lines = engine_response.get("lines")
    if not isinstance(lines, list):
        return
    source = str(engine_response.get("state", {}).get("source", "login")) if isinstance(engine_response.get("state"), dict) else "login"
    if source not in store.LOG_SOURCES:
        source = "login"
    for line in lines[-50:]:
        msg = line.get("msg") if isinstance(line, dict) else str(line)
        if not msg:
            continue
        line_source = line.get("source", source) if isinstance(line, dict) else source
        if line_source not in store.LOG_SOURCES:
            line_source = source
        t = line.get("t", "") if isinstance(line, dict) else ""
        # 避免重复写入：短时间内相同消息视为同一条
        existing = store.list_logs_since(database_factory, since=0, limit=2000)
        if any(item["msg"] == str(msg) for item in existing):
            continue
        activity.push_log(str(msg), line_source, database_factory=database_factory)


def proxy_request(
    path: str,
    *,
    payload: dict[str, Any] | None = None,
    query: dict[str, list[str]] | None = None,
    database_factory: Callable[[], Any] | None = None,
    sub2api_config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Forward a frontend request to the engine and return a normalized result."""
    quota_match = QUOTA_REFRESH_RE.fullmatch(str(path))
    if quota_match:
        engine_path = f"/api/sub2api/accounts/{quota_match.group(1)}/quota/refresh"
        method = "POST"
    elif path in ROUTES:
        engine_path, method = ROUTES[path]
    else:
        return {"ok": False, "error": "unknown login route", "status": 404}
    if method == "POST":
        payload = _normalize_start_payload(path, payload or {})
    try:
        # 代理检查会采样多次（约 10~30 秒），需要更长的等待窗口
        timeout = 60 if path == "/api/sub2api/login/proxy-check" else TIMEOUT_SECONDS
        connection = _connection_payload(sub2api_config)
        status, parsed, raw = _request(
            method, engine_path, payload=payload, query=query, timeout=timeout,
            connection=connection,
            system_proxy=read_system_proxy(),
        )
    except EngineUnavailable as exc:
        return {"ok": False, "error": str(exc), "status": 502}
    if path == "/api/sub2api/login/events":
        _mirror_logs(parsed, database_factory=database_factory)
    result = parsed if isinstance(parsed, dict) else {"raw": raw[:2000]}
    if isinstance(result, dict):
        result.setdefault("ok", 200 <= status < 300)
        result.setdefault("engine_status", status)
    return result


def engine_health() -> dict[str, Any]:
    try:
        status, parsed, _ = _request("GET", "/api/state")
        return {
            "ok": 200 <= status < 300,
            "engine": engine_url(),
            "state": parsed if isinstance(parsed, dict) else None,
        }
    except EngineUnavailable as exc:
        return {"ok": False, "engine": engine_url(), "error": str(exc)}
