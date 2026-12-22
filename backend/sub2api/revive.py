"""Scheduled 401 detection + one-click login revive orchestration.

The backend never runs Playwright itself.  A cycle only reads the engine's
merged revive account list, selects accounts with an explicit 401 / error
state and complete local credentials, then triggers the engine's revive path
(``/refresh`` first, login + Codex OAuth fallback).  At most one background
relogin batch is started per cycle so the browser and export pool are never
contended by the scheduler.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from .reclaim import account_is_401

AUTH_ERROR_TEXT_RE = re.compile(
    r"(?i)(401|unauthorized|invalidated|token[_\s-]*expired|revoked|revoke|授权|过期)"
)
MAX_REVIVE_CANDIDATES = 100


def _count(value: Any) -> int:
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0


def is_auth_error(item: dict[str, Any]) -> bool:
    """Only explicit 401 / auth-error accounts are eligible for auto revive."""
    if item.get("authProblem"):
        return True
    remote = item.get("remote") if isinstance(item.get("remote"), dict) else {}
    if str(remote.get("status") or "").strip().lower() == "error":
        return True
    text = " ".join(
        str(remote.get(key) or "")
        for key in ("errorMessage", "status", "error_message", "last_error")
    )
    return bool(AUTH_ERROR_TEXT_RE.search(text)) or account_is_401({"error_message": text})


def select_revive_candidates(
    accounts: Any,
    *,
    disabled_emails: set[str] | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Return (eligible accounts, emails skipped for missing local credentials).

    ``disabled`` / non-schedulable and ``ok`` / ``not-imported`` accounts are
    never picked up automatically.  A previous failure never disables an
    account permanently: as long as it is still 401 / error with complete
    local credentials, every scheduled cycle retries it.
    """
    candidates: list[dict[str, Any]] = []
    missing_credentials: list[str] = []
    seen: set[str] = set()
    for item in accounts if isinstance(accounts, list) else []:
        if not isinstance(item, dict):
            continue
        email = str(item.get("email") or "").strip().lower()
        if not email or email in seen:
            continue
        seen.add(email)
        if str(item.get("reviveState") or "").strip().lower() != "error":
            continue
        if not is_auth_error(item):
            continue
        if not (item.get("hasPassword") and item.get("hasSecret")):
            missing_credentials.append(email)
            continue
        remote = item.get("remote") if isinstance(item.get("remote"), dict) else {}
        if not str(remote.get("id") or "").strip():
            missing_credentials.append(email)
            continue
        candidates.append(item)
        if len(candidates) >= MAX_REVIVE_CANDIDATES:
            break
    return candidates, missing_credentials


def run_revive_cycle(
    *,
    settings_loader: Callable[[], dict[str, Any]],
    state_loader: Callable[[], dict[str, Any]],
    list_revive_accounts: Callable[[], dict[str, Any]],
    trigger_revive: Callable[[dict[str, Any]], dict[str, Any]],
    store_state: Callable[[dict[str, Any]], None],
    now: Callable[[], str],
) -> dict[str, Any]:
    """Run one detection + trigger cycle and persist the revive result."""
    settings = settings_loader()
    state = state_loader()
    if not settings.get("enabled", False):
        return {"ok": True, "skipped": True, "reason": "disabled", "settings": settings, "state": state}
    if not settings.get("revive_on_401", True):
        return {"ok": True, "skipped": True, "reason": "revive_disabled", "settings": settings, "state": state}

    raw = list_revive_accounts()
    if not isinstance(raw, dict):
        raw = {}
    accounts = raw.get("accounts") if isinstance(raw.get("accounts"), list) else []
    transport_ok = bool(raw.get("ok", False))
    summary_stats = raw.get("summary") if isinstance(raw.get("summary"), dict) else {}
    error_emails = {
        str(item.get("email") or "").strip().lower()
        for item in accounts
        if isinstance(item, dict)
        and str(item.get("reviveState") or "").strip().lower() == "error"
        and is_auth_error(item)
    }
    disabled_emails = {
        str(item).strip().lower()
        for item in (state.get("revive_disabled_emails") or [])
        if str(item).strip()
    } & error_emails
    candidates, missing_credentials = select_revive_candidates(
        accounts, disabled_emails=disabled_emails
    )
    raw_attempts = state.get("revive_attempts")
    attempt_counts = {
        str(email).strip().lower(): _count(count)
        for email, count in (raw_attempts.items() if isinstance(raw_attempts, dict) else [])
        if str(email).strip()
    }

    refreshed: list[dict[str, str]] = []
    started: list[dict[str, str]] = []
    failed: list[dict[str, Any]] = []
    busy = False
    transport_error = "" if transport_ok else str(raw.get("error") or "读取复活账号列表失败")[:500]

    if transport_ok:
        for item in candidates:
            email = str(item.get("email") or "").strip().lower()
            remote = item.get("remote") if isinstance(item.get("remote"), dict) else {}
            remote_id = str(remote.get("id") or "").strip()
            try:
                response = trigger_revive({"id": remote_id, "email": email})
            except Exception as exc:  # noqa: BLE001 - one account must not break the cycle
                failed.append({"email": email, "reason": str(exc)[:240], "fatal": False})
                transport_error = str(exc)[:500]
                break
            if not isinstance(response, dict):
                failed.append({"email": email, "reason": "复活服务返回格式无效", "fatal": False})
                transport_error = "复活服务返回格式无效"
                break
            status = int(response.get("status") or response.get("engine_status") or 200)
            if status == 409 or status == 429:
                error_text = str(response.get("error") or response.get("detail") or "")
                if "代理" in error_text or "出海" in error_text:
                    # 出海代理未开启/被拒：明确记录原因，不误报成“复活服务忙”。
                    transport_error = error_text[:500]
                else:
                    busy = True
                break
            if status >= 500:
                failed.append({"email": email, "reason": str(response.get("error") or "复活服务暂不可用")[:240], "fatal": False})
                transport_error = str(response.get("error") or "复活服务暂不可用")[:500]
                break
            attempt_counts[email] = attempt_counts.get(email, 0) + 1
            if response.get("ok", False):
                via = str(response.get("via") or "refresh")
                if via == "relogin":
                    started.append({"email": email, "via": via})
                    # Only one background relogin batch at a time; refresh may
                    # continue for remaining candidates in the next cycle.
                    break
                refreshed.append({"email": email, "via": via})
            else:
                reason = str(response.get("error") or "复活失败")[:240]
                fatal = str(response.get("via") or "") == "none" or "补充" in reason
                failed.append({"email": email, "reason": reason, "fatal": fatal})
                if fatal:
                    disabled_emails.add(email)

    scanned = _count(summary_stats.get("total")) or len(accounts)
    error_total = _count(summary_stats.get("error")) or len(candidates) + len(missing_credentials)
    if transport_error:
        outcome, history_status = "error", "error"
    elif busy:
        outcome, history_status = "busy", "partial"
    elif started or refreshed:
        outcome = "revived" if not failed else "partial"
        history_status = "success" if not failed else "partial"
    elif failed:
        outcome, history_status = "failed", "partial"
    else:
        outcome, history_status = "no_401", "success"

    recovery_message = (
        transport_error
        or ("复活任务已由引擎并发池执行，稍后查看运行日志" if started else "")
        or (f"{len(refreshed)} 个账号通过 Sub2API 续期复活" if refreshed else "")
        or ("当前没有需要自动复活的 401 / error 账号" if outcome == "no_401" else "")
        or ("复活服务忙，本轮跳过" if busy else "")
        or ("本轮复活未成功，请查看逐账号原因" if failed else "")
    )
    revive_summary = {
        "queued": len(started),
        "refreshed": len(refreshed),
        "started": len(started),
        "failed": len(failed),
        "skipped_credentials": len(missing_credentials),
        "candidates": len(candidates),
    }
    summary = {
        "ok": not transport_error,
        "outcome": outcome,
        "recovery_status": "error" if transport_error else ("success" if (refreshed or started) else "none"),
        "recovery_ok": bool(refreshed or started) and not transport_error,
        "recovery_message": recovery_message,
        "scanned_accounts": scanned,
        "accounts_401": error_total,
        "revive_candidates": len(candidates),
        "revive_summary": revive_summary,
        "revived": refreshed,
        "started": started,
        "failed": failed,
        "skipped_credentials": missing_credentials,
        "retryable_emails": [
            str(item.get("email") or "").strip().lower()
            for item in failed
            if not item.get("fatal")
        ],
        "busy": busy,
    }
    run_at = now()
    # Keep legacy fields out of new writes; read_automation_state still accepts
    # them so existing installations and history never break on upgrade.
    next_state = {
        "last_run": run_at,
        "last_error": transport_error,
        "last_result": summary,
        "imported_order_nos": [
            str(item).strip() for item in (state.get("imported_order_nos") or [])
            if str(item).strip()
        ][-500:],
        "revive_attempts": dict(list(attempt_counts.items())[:500]),
        "revive_disabled_emails": sorted(disabled_emails)[:100],
        "revive_history": (
            (state.get("revive_history") if isinstance(state.get("revive_history"), list) else [])
            + [{"run_at": run_at, "status": history_status, **summary}]
        )[-20:],
        "run_history": (
            (state.get("run_history") if isinstance(state.get("run_history"), list) else [])
            + [{"run_at": run_at, "status": history_status, **summary}]
        )[-20:],
    }
    store_state(next_state)
    return {"ok": not transport_error, "settings": settings, "state": next_state, "result": summary}
