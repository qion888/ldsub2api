"""Sub2API configuration and automation-state normalization."""

from __future__ import annotations

from typing import Any, Callable

from .constants import (
    CODEX_FINGERPRINT_MODES,
    DEFAULT_AUTOMATION,
    DEFAULT_IMPORT_POLICY,
    DEFAULT_URL,
    IMPORT_MODES,
    MAX_GROUPS,
    PROXY_MODES,
)

ReadSetting = Callable[[str, dict[str, Any]], dict[str, Any]]
StoreSetting = Callable[[str, dict[str, Any]], None]
NormalizeUrl = Callable[[Any, str], str]


def read_settings(
    read_setting: ReadSetting,
    normalize_url: NormalizeUrl,
    *,
    reveal: bool = False,
) -> dict[str, Any]:
    value = read_setting("sub2api", {"base_url": DEFAULT_URL, "admin_key": ""})
    base_url = normalize_url(value.get("base_url"), DEFAULT_URL)
    admin_key = str(value.get("admin_key") or "").strip()
    if reveal:
        return {"base_url": base_url, "admin_key": admin_key}
    masked = (admin_key[:4] + "..." + admin_key[-4:]) if len(admin_key) > 10 else ("*" * len(admin_key))
    return {"base_url": base_url, "admin_key_set": bool(admin_key), "admin_key_mask": masked}


def read_automation_settings(read_setting: ReadSetting) -> dict[str, Any]:
    value = read_setting("sub2api_automation", DEFAULT_AUTOMATION)
    try:
        interval = min(max(int(value.get("interval_seconds") or 300), 10), 86400)
    except (TypeError, ValueError):
        interval = 300
    try:
        max_reclaim_attempts = min(max(int(value.get("max_reclaim_attempts") or 3), 1), 20)
    except (TypeError, ValueError):
        max_reclaim_attempts = 3
    proxy_id = value.get("proxy_id")
    try:
        proxy_id = int(proxy_id) if proxy_id not in (None, "") else None
    except (TypeError, ValueError):
        proxy_id = None
    raw_groups = value.get("group_ids")
    if not isinstance(raw_groups, list):
        raw_groups = []
    try:
        group_ids = sorted({int(item) for item in raw_groups if int(item) > 0})
    except (TypeError, ValueError):
        group_ids = []
    try:
        revive_concurrency = min(max(int(value.get("revive_concurrency") or 2), 1), 5)
    except (TypeError, ValueError):
        revive_concurrency = 2
    mode = str(value.get("codex_fingerprint_mode") or "off").strip().lower()
    if mode not in CODEX_FINGERPRINT_MODES:
        mode = "off"
    return {
        "enabled": bool(value.get("enabled", False)),
        "interval_seconds": interval,
        "auto_import": bool(value.get("auto_import", False)),
        "max_reclaim_attempts": max_reclaim_attempts,
        "revive_on_401": bool(value.get("revive_on_401", True)),
        "revive_concurrency": revive_concurrency,
        "proxy_id": proxy_id,
        "group_ids": group_ids,
        "codex_fingerprint_mode": mode,
    }


def read_automation_state(read_setting: ReadSetting) -> dict[str, Any]:
    fallback = {
        "last_run": None,
        "last_error": "",
        "last_result": None,
        "pending_card_codes": [],
        "retryable_card_codes": [],
        "reclaim_attempts": {},
        "attempt_limited_card_codes": [],
        "imported_order_nos": [],
        "revive_attempts": {},
        "revive_disabled_emails": [],
        "revive_history": [],
        "run_history": [],
    }
    value = read_setting("sub2api_automation_state", fallback)
    if not isinstance(value, dict):
        return fallback
    pending = value.get("pending_card_codes")
    retryable = value.get("retryable_card_codes")
    raw_attempts = value.get("reclaim_attempts")
    attempts = {}
    if isinstance(raw_attempts, dict):
        for code, count in raw_attempts.items():
            code = str(code).strip()
            try:
                count = max(0, int(count))
            except (TypeError, ValueError):
                continue
            if code and count:
                attempts[code[:160]] = count
    limited = value.get("attempt_limited_card_codes")
    imported = value.get("imported_order_nos")
    history = value.get("run_history")
    revive_attempts = value.get("revive_attempts")
    revive_disabled = value.get("revive_disabled_emails")
    revive_history = value.get("revive_history")
    pending = pending if isinstance(pending, list) else []
    retryable = retryable if isinstance(retryable, list) else []
    limited = limited if isinstance(limited, list) else []
    imported = imported if isinstance(imported, list) else []
    history = [item for item in history if isinstance(item, dict)] if isinstance(history, list) else []
    revive_counts = {}
    if isinstance(revive_attempts, dict):
        for email, count in revive_attempts.items():
            email = str(email).strip().lower()
            try:
                count = max(0, int(count))
            except (TypeError, ValueError):
                continue
            if email and count:
                revive_counts[email[:160]] = count
    revive_disabled_list = (
        [str(item).strip().lower() for item in revive_disabled if str(item).strip()]
        if isinstance(revive_disabled, list) else []
    )[:100]
    revive_history_list = (
        [item for item in revive_history if isinstance(item, dict)]
        if isinstance(revive_history, list) else []
    )[-20:]
    return {
        "last_run": value.get("last_run"),
        "last_error": str(value.get("last_error") or "")[:500],
        "last_result": value.get("last_result") if isinstance(value.get("last_result"), dict) else None,
        # 旧卡密字段只兼容读取，不再写入新数据。
        "pending_card_codes": pending[:100],
        "retryable_card_codes": retryable[:100],
        "reclaim_attempts": dict(list(attempts.items())[:500]),
        "attempt_limited_card_codes": [str(item).strip() for item in limited if str(item).strip()][:100],
        "imported_order_nos": imported[-500:],
        "revive_attempts": dict(list(revive_counts.items())[:500]),
        "revive_disabled_emails": revive_disabled_list,
        "revive_history": revive_history_list,
        "run_history": history[-20:],
    }


def save_automation_settings(
    data: dict[str, Any],
    *,
    has_admin_key: Callable[[], bool],
    store_setting: StoreSetting,
) -> dict[str, Any]:
    try:
        interval = min(max(int(data.get("interval_seconds") or 300), 10), 86400)
    except (TypeError, ValueError) as exc:
        raise ValueError("自动监控间隔必须是 10 到 86400 秒") from exc
    try:
        max_reclaim_attempts = min(max(int(data.get("max_reclaim_attempts") or 3), 1), 20)
    except (TypeError, ValueError) as exc:
        raise ValueError("401 reclaim attempts must be between 1 and 20") from exc
    try:
        revive_concurrency = min(max(int(data.get("revive_concurrency") or 2), 1), 5)
    except (TypeError, ValueError) as exc:
        raise ValueError("复活并发数必须是 1 到 5") from exc
    mode = str(data.get("codex_fingerprint_mode") or "off").strip().lower()
    if mode not in CODEX_FINGERPRINT_MODES:
        raise ValueError("Codex 指纹收敛模式无效")
    proxy_id = data.get("proxy_id")
    try:
        proxy_id = int(proxy_id) if proxy_id not in (None, "") else None
    except (TypeError, ValueError) as exc:
        raise ValueError("自动导入代理无效") from exc
    raw_groups = data.get("group_ids") or []
    if not isinstance(raw_groups, list) or len(raw_groups) > MAX_GROUPS:
        raise ValueError("自动导入分组无效")
    try:
        group_ids = sorted({int(item) for item in raw_groups})
    except (TypeError, ValueError) as exc:
        raise ValueError("自动导入分组无效") from exc
    if any(item < 1 for item in group_ids):
        raise ValueError("自动导入分组无效")
    enabled = bool(data.get("enabled", False))
    auto_import = bool(data.get("auto_import", False))
    revive_on_401 = bool(data.get("revive_on_401", True))
    if enabled:
        if not has_admin_key():
            raise ValueError("请先配置 Sub2API 管理员密钥")
        if auto_import and (proxy_id is None or not group_ids):
            raise ValueError("启用自动导入前必须选择代理和至少一个分组")
    value = {
        "enabled": enabled,
        "interval_seconds": interval,
        "auto_import": auto_import,
        "max_reclaim_attempts": max_reclaim_attempts,
        "revive_on_401": revive_on_401,
        "revive_concurrency": revive_concurrency,
        "proxy_id": proxy_id,
        "group_ids": group_ids,
        "codex_fingerprint_mode": mode,
    }
    store_setting("sub2api_automation", value)
    return value


def read_import_policy(read_setting: ReadSetting) -> dict[str, Any]:
    """Normalize the extended Sub2API import policy, with safe defaults."""
    value = read_setting("sub2api_import_policy", DEFAULT_IMPORT_POLICY)
    value = value if isinstance(value, dict) else {}

    def as_int(key: str, default: int, low: int, high: int) -> int:
        try:
            return min(max(int(value.get(key, default)), low), high)
        except (TypeError, ValueError):
            return default

    mode = str(value.get("import_mode", "data")).strip().lower()
    if mode not in IMPORT_MODES:
        mode = "data"
    proxy_mode = str(value.get("proxy_mode", "direct")).strip().lower()
    if proxy_mode not in PROXY_MODES:
        proxy_mode = "direct"
    raw_groups = value.get("group_ids")
    if not isinstance(raw_groups, list):
        raw_groups = []
    try:
        group_ids = sorted({int(item) for item in raw_groups if int(item) > 0})
    except (TypeError, ValueError):
        group_ids = []
    group_ids = group_ids[:MAX_GROUPS]
    return {
        "group_ids": group_ids,
        "import_mode": mode,
        "proxy_mode": proxy_mode,
        "proxy_id": as_int("proxy_id", 0, 0, 1_000_000),
        "concurrency": as_int("concurrency", 10, 1, 100),
        "priority": as_int("priority", 1, 0, 100),
        "timeout_ms": as_int("timeout_ms", 15000, 1000, 300000),
        "skip_default_group_bind": bool(value.get("skip_default_group_bind", False)),
        "dedupe_on_import": bool(value.get("dedupe_on_import", True)),
        "keep_local_export": bool(value.get("keep_local_export", True)),
        "verify_tls": bool(value.get("verify_tls", True)),
        "auto_import_after_2fa": bool(value.get("auto_import_after_2fa", False)),
        "login_retries": as_int("login_retries", 3, 1, 10),
    }


def save_import_policy(
    data: dict[str, Any],
    *,
    store_setting: StoreSetting,
) -> dict[str, Any]:
    """Validate and persist the extended Sub2API import policy."""
    value = read_import_policy(lambda key, default: data if key == "sub2api_import_policy" else default)
    store_setting("sub2api_import_policy", value)
    return value
