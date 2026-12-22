"""Activity log service with a bounded in-memory mirror and persistence.

Mirrors the reference project's ``pushLog`` / ``setLogSource`` design: entries
carry a source label so the UI can color-code and filter (login, batch login,
export, revive, etc.).  Lines are persisted to SQLite (via ``store``) and
kept in a small in-memory ring buffer for fast reads.
"""

from __future__ import annotations

import json
import threading
from collections import deque
from datetime import datetime, timezone
from typing import Any, Callable

from . import store

LOG_SOURCE_LABEL = {
    "system": "系统",
    "login": "登录",
    "login-batch": "批量登录",
    "export": "导出",
    "revive": "复活",
    "codex": "Codex回传",
    "phone": "手机验证",
    "import": "导入",
    "vault": "账号仓库",
    "2fa": "改2FA",
    "2fa-batch": "批量2FA",
}

RING_SIZE = 600
_lock = threading.Lock()
_ring: deque[dict[str, Any]] = deque(maxlen=RING_SIZE)
_last_id = 0


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def configure_persistence(database_factory: Callable[[], Any]) -> None:
    """Bind the store database factory and seed the ring from persisted logs."""
    global _last_id
    with _lock:
        rows = store.list_logs_since(database_factory, since=0, limit=RING_SIZE)
        _ring.clear()
        _ring.extend(rows)
        _last_id = max((int(row["id"]) for row in rows), default=0)


def push_log(
    msg: str,
    source: str = "system",
    database_factory: Callable[[], Any] | None = None,
) -> dict[str, Any]:
    """Append one log line; persist when a database factory is available."""
    global _last_id
    source = source if source in LOG_SOURCE_LABEL else "system"
    entry_id = 0
    if database_factory is not None:
        try:
            entry_id = store.append_log(
                database_factory, now=_now(), source=source, msg=str(msg)
            )
        except Exception:  # noqa: BLE001 - logging must never break the worker
            entry_id = 0
    with _lock:
        if entry_id:
            _last_id = max(_last_id, entry_id)
        else:
            _last_id += 1
            entry_id = _last_id
        entry = {"id": entry_id, "t": _now(), "source": source, "msg": str(msg)[:4000]}
        _ring.append(entry)
        return dict(entry)


def list_events(
    *,
    since: int = 0,
    source: str = "",
    database_factory: Callable[[], Any] | None = None,
) -> dict[str, Any]:
    """Return incremental log lines with id greater than ``since``."""
    since = max(0, int(since))
    if database_factory is not None:
        try:
            rows = store.list_logs_since(
                database_factory, since=since, source=source, limit=2000
            )
        except Exception:  # noqa: BLE001 - fall back to in-memory mirror
            rows = []
        latest = rows[-1]["id"] if rows else since
        return {
            "ok": True,
            "events": rows,
            "latest": latest,
            "sources": LOG_SOURCE_LABEL,
        }
    with _lock:
        events = [
            dict(item)
            for item in _ring
            if int(item["id"]) > since and (not source or item["source"] == source)
        ]
    latest = events[-1]["id"] if events else since
    return {"ok": True, "events": events, "latest": latest, "sources": LOG_SOURCE_LABEL}


def clear_logs(database_factory: Callable[[], Any] | None = None) -> None:
    global _last_id
    with _lock:
        _ring.clear()
        _last_id = 0
    if database_factory is not None:
        try:
            with database_factory() as connection:
                connection.execute("DELETE FROM activity_logs")
        except Exception:  # noqa: BLE001
            pass


def sources() -> dict[str, str]:
    return dict(LOG_SOURCE_LABEL)


def to_json_line(entry: dict[str, Any]) -> str:
    return json.dumps(entry, ensure_ascii=False)
