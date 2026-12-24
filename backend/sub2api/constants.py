"""Shared limits and defaults for the Sub2API integration."""

DEFAULT_URL = "http://127.0.0.1:8080"
DEFAULT_AUTOMATION = {
    "enabled": False,
    "interval_seconds": 300,
    "auto_import": False,
    "max_reclaim_attempts": 3,
    # 2026-12-22 · 复活语义策略（旧卡密字段保留兼容读）
    "revive_on_401": True,
    "revive_concurrency": 2,
    "proxy_id": None,
    "group_ids": [],
    "codex_fingerprint_mode": "off",
}
# Extended Sub2API connection/import policy (mirrors the reference tool).
DEFAULT_IMPORT_POLICY = {
    "group_ids": [],                  # 目标分组（独立于定时自动化的分组）
    "import_mode": "data",            # data | codex-session
    "proxy_mode": "direct",           # direct | bound
    "proxy_id": 0,                    # 0 = follow JSON / no fixed proxy
    "concurrency": 10,          # 导入账号的并发额度（账号属性）
    "priority": 1,             # 导入账号的调度优先级（账号属性）
    "timeout_ms": 15000,
    "skip_default_group_bind": False,
    "dedupe_on_import": True,
    "keep_local_export": True,
    "verify_tls": True,
    "auto_import_after_2fa": False,
    "login_retries": 3,               # 登录/导出 JSON 时每个账号的重试次数（含首次）
}
IMPORT_MODES = {"data", "codex-session"}
PROXY_MODES = {"direct", "bound"}
CODEX_FINGERPRINT_MODES = {"off", "device", "session", "full"}
MAX_ACCOUNTS = 5000
MAX_PROXIES = 5000
MAX_BUNDLES = 50
MAX_GROUPS = 100
MAX_RECLAIM_CODES = 100
