"""HTTP route handlers for the Sub2API integration."""

from __future__ import annotations

import re
from typing import Any, Callable

from .card_import_history import RetryFailed, RetryNotAllowed
from .constants import DEFAULT_URL
from .login_proxy import MAX_REVIVE_EMAILS, QUOTA_REFRESH_RE, REVIVE_PATHS

SendJson = Callable[[Any, int], Any]


def handle_login(
    path: str,
    *,
    send_json: SendJson,
    proxy: Callable[..., dict[str, Any]],
    method: str = "GET",
    data: dict[str, Any] | None = None,
    query_values: dict[str, list[str]] | None = None,
    principal: dict[str, Any] | None = None,
    sub2api_config_loader: Callable[[], dict[str, Any] | None] | None = None,
) -> bool:
    """Route login-engine proxy endpoints.  Keeps main.py free of proxy logic."""
    connection = sub2api_config_loader() if sub2api_config_loader else None
    is_login = str(path).startswith("/api/sub2api/login/")
    is_revive = path in REVIVE_PATHS or bool(QUOTA_REFRESH_RE.fullmatch(str(path)))
    if not is_login and not is_revive:
        return False
    # 复活入口做边界校验，避免把空列表或非法邮箱丢给后台任务。
    if is_revive and method == "POST":
        if path == "/api/sub2api/revive/one" and not str((data or {}).get("id") or "").strip():
            send_json({"detail": "缺少账号 ID"}, 400)
            return True
        if path == "/api/sub2api/revive/batch":
            raw_emails = (data or {}).get("emails")
            emails = [
                str(item).strip()
                for item in raw_emails
                if isinstance(raw_emails, list) and str(item).strip()
            ] if isinstance(raw_emails, list) else []
            if not emails or len(emails) > MAX_REVIVE_EMAILS:
                send_json({"detail": f"请提供 1 到 {MAX_REVIVE_EMAILS} 个需要复活的邮箱"}, 400)
                return True
            data = {**(data or {}), "emails": list(dict.fromkeys(emails))}
    if str(path).startswith("/api/sub2api/login/migration/"):
        # The underlying engine has one global browser/queue, so these new
        # capabilities require an authenticated administrator even in self-use.
        if not principal or principal.get("role") != "admin":
            send_json({"ok": False, "error": "授权与转换工作台需要管理员登录"}, 403)
            return True
        from . import gpt_migration
        try:
            result = gpt_migration.proxy_request(
                path, method=method, payload=data, query=query_values,
                sub2api_config=connection,
            )
            status = int(result.get("engine_status", 502))
            if status < 100 or status > 599:
                status = 502
        except Exception:  # Never expose upstream URLs, sessions or secrets.
            result, status = {"ok": False, "error": "迁移服务暂不可用，请稍后重试"}, 502
        send_json(result, status)
        return True
    try:
        result = proxy(
            path,
            payload=data if method == "POST" else None,
            query=query_values if method == "GET" else None,
        )
    except Exception as exc:  # noqa: BLE001 - never let the proxy crash the handler
        send_json({"ok": False, "error": str(exc)[:200]}, 502)
        return True
    if isinstance(result, dict):
        status = int(result.get("engine_status", result.get("status", 200)))
    else:
        status = 200
    send_json(result, status)
    return True


def handle_get(
    path: str,
    *,
    send_json: SendJson,
    settings_loader: Callable[..., dict[str, Any]],
    automation_settings_loader: Callable[[], dict[str, Any]],
    automation_state_loader: Callable[[], dict[str, Any]],
    options_loader: Callable[[], dict[str, Any]],
    account_loader: Callable[[dict[str, list[str]]], dict[str, Any]] | None = None,
    card_import_history_loader: Callable[[dict[str, list[str]]], dict[str, Any]] | None = None,
    activity_loader: Callable[[dict[str, list[str]]], dict[str, Any]] | None = None,
    import_policy_loader: Callable[[], dict[str, Any]] | None = None,
    query_values: dict[str, list[str]] | None = None,
) -> bool:
    if path == "/api/sub2api/config":
        config = settings_loader()
        if import_policy_loader is not None:
            config = dict(config)
            config["policy"] = import_policy_loader()
        send_json(config, 200)
        return True
    if path == "/api/sub2api/automation":
        send_json(
            {
                "ok": True,
                "settings": automation_settings_loader(),
                "state": automation_state_loader(),
            },
            200,
        )
        return True
    if path == "/api/sub2api/options":
        try:
            send_json(options_loader(), 200)
        except ValueError as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        return True
    if path == "/api/sub2api/accounts":
        if account_loader is None:
            return False
        try:
            send_json(account_loader(query_values or {}), 200)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        return True
    if path == "/api/sub2api/card-import-records":
        if card_import_history_loader is None:
            return False
        try:
            send_json(card_import_history_loader(query_values or {}), 200)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        return True
    if path in ("/api/sub2api/activity/events", "/api/sub2api/activity"):
        if activity_loader is None:
            return False
        try:
            send_json(activity_loader(query_values or {}), 200)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        return True
    return False


def handle_post(
    path: str,
    data: dict[str, Any],
    *,
    send_json: SendJson,
    test_connection: Callable[[], dict[str, Any]],
    reclaim_accounts: Callable[..., dict[str, Any]],
    refresh_reclaim: Callable[..., dict[str, Any]],
    run_automation: Callable[[], dict[str, Any]],
    import_payload: Callable[..., dict[str, Any]],
    test_account: Callable[[int], dict[str, Any]] | None = None,
    card_import_history_creator: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
    card_import_history_retry: Callable[[int], dict[str, Any]] | None = None,
    card_import_history_deleter: Callable[[int], dict[str, Any]] | None = None,
    card_import_history_batch_deleter: Callable[[list[int]], dict[str, Any]] | None = None,
    retry_reclaim: Callable[..., dict[str, Any]] | None = None,
    persist_automation_retry: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
) -> bool:
    if path == "/api/sub2api/card-import-records/delete":
        if card_import_history_deleter is None:
            return False
        try:
            send_json(card_import_history_deleter(data.get("id")), 200)
        except LookupError as exc:
            send_json({"detail": str(exc)}, 404)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        return True

    if path == "/api/sub2api/card-import-records/batch-delete":
        if card_import_history_batch_deleter is None:
            return False
        try:
            send_json(card_import_history_batch_deleter(data.get("ids")), 200)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        return True

    if path == "/api/sub2api/card-import-records":
        if card_import_history_creator is None:
            return False
        try:
            send_json(card_import_history_creator(data), 201)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        return True

    retry_match = re.fullmatch(r"/api/sub2api/card-import-records/(\d+)/retry", path)
    if retry_match:
        if card_import_history_retry is None:
            return False
        try:
            result = card_import_history_retry(int(retry_match.group(1)))
            send_json(result, 200 if result.get("ok", False) else 502)
        except LookupError as exc:
            send_json({"detail": str(exc)}, 404)
        except RetryNotAllowed as exc:
            send_json({"detail": str(exc)}, 409)
        except RetryFailed as exc:
            send_json({"detail": str(exc)}, 502)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        except Exception as exc:
            send_json({"detail": str(exc)[:240]}, 502)
        return True

    if path == "/api/sub2api/test":
        try:
            send_json(test_connection(), 200)
        except ValueError as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        return True

    account_test = re.fullmatch(r"/api/sub2api/accounts/(\d+)/test", path)
    if account_test:
        if test_account is None:
            return False
        try:
            send_json(test_account(int(account_test.group(1))), 200)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        return True

    if path in ("/api/sub2api/reclaim-401/retry", "/api/sub2api/reclaim401/retry"):
        if retry_reclaim is None:
            return False
        raw_codes = data.get("card_codes")
        if not isinstance(raw_codes, list) or not any(str(code).strip() for code in raw_codes):
            send_json({"detail": "请提供需要重新找回的 card_codes 数组"}, 400)
            return True
        if len(raw_codes) > 100:
            send_json({"detail": "一次最多重新找回 100 个卡密"}, 400)
            return True
        try:
            exclude_order_nos = data.get("exclude_order_nos")
            result = (
                retry_reclaim(raw_codes, exclude_order_nos=exclude_order_nos)
                if isinstance(exclude_order_nos, list)
                else retry_reclaim(raw_codes)
            )
            if not isinstance(result, dict):
                send_json({"detail": "401 重试返回格式无效"}, 502)
                return True
            if data.get("persist_automation") and persist_automation_retry is not None:
                persisted = persist_automation_retry(result)
                if isinstance(persisted, dict):
                    result = persisted
            if not result.get("ok", False):
                failure = result.get("result") if isinstance(result.get("result"), dict) else {}
                result = {
                    **result,
                    "detail": str(
                        failure.get("error") or result.get("error") or "401 找回服务请求失败"
                    )[:240],
                }
            send_json(result, 200 if result.get("ok", False) else 502)
        except ValueError as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        except Exception as exc:
            send_json({"detail": str(exc)[:240]}, 502)
        return True

    if path in ("/api/sub2api/reclaim-401", "/api/sub2api/reclaim401"):
        try:
            exclude_order_nos = data.get("exclude_order_nos")
            result = (
                reclaim_accounts(exclude_order_nos=exclude_order_nos)
                if isinstance(exclude_order_nos, list)
                else reclaim_accounts()
            )
            if not isinstance(result, dict):
                send_json({"detail": "401 找回返回格式无效"}, 502)
                return True
            if not result.get("ok", False):
                failure = result.get("result") if isinstance(result.get("result"), dict) else {}
                detail = str(
                    failure.get("error") or result.get("error") or "401 找回服务返回失败"
                )[:240]
                result = {**result, "detail": detail}
            send_json(result, 200 if result.get("ok", False) else 502)
        except ValueError as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        return True

    if path == "/api/sub2api/reclaim-progress":
        raw_codes = data.get("card_codes")
        if not isinstance(raw_codes, list) or not any(str(code).strip() for code in raw_codes):
            send_json({"detail": "请提供需要查询的 card_codes 数组"}, 400)
            return True
        if len(raw_codes) > 100:
            send_json({"detail": "一次最多查询 100 个卡密"}, 400)
            return True
        try:
            exclude_order_nos = data.get("exclude_order_nos")
            result = (
                refresh_reclaim(raw_codes, exclude_order_nos=exclude_order_nos)
                if isinstance(exclude_order_nos, list)
                else refresh_reclaim(raw_codes)
            )
            if not isinstance(result, dict):
                send_json({"detail": "401 进度返回格式无效"}, 502)
            else:
                send_json(result, 200 if result.get("ok", False) else 502)
        except ValueError as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        except Exception as exc:
            send_json({"detail": str(exc)[:240]}, 502)
        return True

    if path == "/api/sub2api/automation/run":
        result = run_automation()
        send_json(result, 200 if result.get("ok", False) else 502)
        return True

    if path == "/api/sub2api/import":
        try:
            source = data.get("data") if "data" in data else data
            result = import_payload(
                source,
                proxy_id=data.get("proxy_id"),
                group_ids=data.get("group_ids"),
                codex_fingerprint_mode=(
                    data.get("codex_fingerprint_mode")
                    if "codex_fingerprint_mode" in data
                    else None
                ),
                assign_existing=data.get("assign_existing") if "assign_existing" in data else None,
                endpoint=str(data.get("endpoint") or "/api/v1/admin/accounts/data"),
                reclaim_order_nos=data.get("reclaim_order_nos"),
            )
            send_json(result, 200)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        except RuntimeError as exc:
            send_json({"detail": str(exc)}, 502)
        return True
    return False


def handle_delete(
    path: str,
    *,
    send_json: SendJson,
    delete_account: Callable[[int], dict[str, Any]] | None = None,
    card_import_history_deleter: Callable[[int], dict[str, Any]] | None = None,
) -> bool:
    card_import_match = re.fullmatch(r"/api/sub2api/card-import-records/(\d+)", path)
    if card_import_match:
        if card_import_history_deleter is None:
            return False
        try:
            send_json(card_import_history_deleter(int(card_import_match.group(1))), 200)
        except LookupError as exc:
            send_json({"detail": str(exc)}, 404)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        return True

    account_match = re.fullmatch(r"/api/sub2api/accounts/(\d+)", path)
    if not account_match:
        return False
    if delete_account is None:
        return False
    try:
        send_json(delete_account(int(account_match.group(1))), 200)
    except (TypeError, ValueError) as exc:
        send_json({"detail": str(exc)}, 400)
    except RuntimeError as exc:
        send_json({"detail": str(exc)}, 502)
    return True


def handle_put(
    path: str,
    data: dict[str, Any],
    *,
    send_json: SendJson,
    normalize_url: Callable[[Any, str], str],
    store_setting: Callable[[str, dict[str, Any]], None],
    settings_loader: Callable[..., dict[str, Any]],
    save_automation_settings: Callable[[dict[str, Any]], dict[str, Any]],
    automation_state_loader: Callable[[], dict[str, Any]],
    save_import_policy: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
    card_import_history_updater: Callable[[int, dict[str, Any]], dict[str, Any]] | None = None,
) -> bool:
    card_import_match = re.fullmatch(r"/api/sub2api/card-import-records/(\d+)", path)
    if card_import_match:
        if card_import_history_updater is None:
            return False
        try:
            send_json(card_import_history_updater(int(card_import_match.group(1)), data), 200)
        except LookupError as exc:
            send_json({"detail": str(exc)}, 404)
        except (TypeError, ValueError) as exc:
            send_json({"detail": str(exc)}, 400)
        return True

    if path == "/api/sub2api/config":
        current = settings_loader(reveal=True)
        raw_base = data.get("base_url")
        if raw_base is None or str(raw_base).strip() == "":
            # 空白提交只表示“不修改服务地址”，不能把数据库里已保存的地址重置成默认地址。
            base_url = normalize_url(current.get("base_url"), DEFAULT_URL)
        else:
            try:
                base_url = normalize_url(raw_base, DEFAULT_URL)
            except ValueError as exc:
                send_json({"detail": str(exc)}, 400)
                return True
        supplied_key = data.get("admin_key")
        if supplied_key is None or str(supplied_key).strip() == "":
            admin_key = current["admin_key"]
        else:
            admin_key = str(supplied_key).strip()
        if len(admin_key) > 512:
            send_json({"detail": "管理员密钥过长"}, 400)
            return True
        store_setting("sub2api", {"base_url": base_url, "admin_key": admin_key})
        policy = None
        if save_import_policy is not None and isinstance(data.get("policy"), dict):
            policy = save_import_policy(data["policy"])
        result = settings_loader()
        if policy is not None:
            result = dict(result)
            result["policy"] = policy
        send_json(result, 200)
        return True

    if path == "/api/sub2api/automation":
        try:
            settings = save_automation_settings(data)
        except ValueError as exc:
            send_json({"detail": str(exc)}, 400)
            return True
        send_json(
            {"ok": True, "settings": settings, "state": automation_state_loader()},
            200,
        )
        return True
    return False
