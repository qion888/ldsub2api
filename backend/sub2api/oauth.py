"""OpenAI / Codex CLI OAuth (PKCE S256) helpers.

Ported from the reference project's ``lib/oauth.js``.  All cryptographic
operations use the Python standard library; network calls are injected via a
``RequestJson`` callback so the module stays testable and consistent with the
rest of the backend (which wraps ``urllib.request``).
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
from typing import Any, Callable
from urllib.parse import urlencode, urlparse, parse_qs

RequestJson = Callable[..., tuple[int, Any, str]]

CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann"
AUTHORIZE_URL = "https://auth.openai.com/oauth/authorize"
TOKEN_URL = "https://auth.openai.com/oauth/token"
REDIRECT_URI = "http://localhost:1455/auth/callback"
SCOPE = "openid profile email offline_access"


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def generate_pkce() -> dict[str, str]:
    """Return verifier / S256 challenge / state for an OAuth authorization."""
    verifier = _b64url(secrets.token_bytes(32))
    challenge = _b64url(hashlib.sha256(verifier.encode("ascii")).digest())
    state = _b64url(secrets.token_bytes(16))
    return {"verifier": verifier, "challenge": challenge, "state": state}


def build_auth_url(pkce: dict[str, str]) -> str:
    params = {
        "response_type": "code",
        "client_id": CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "scope": SCOPE,
        "state": pkce.get("state", ""),
        "code_challenge": pkce.get("challenge", ""),
        "code_challenge_method": "S256",
        "id_token_add_organizations": "true",
        "codex_cli_simplified_flow": "true",
    }
    return AUTHORIZE_URL + "?" + urlencode(params)


def extract_code_from_callback(callback_url: str) -> dict[str, str]:
    """Parse ``?code=...&state=...`` or ``?error=...`` from the callback URL."""
    try:
        parsed = urlparse(str(callback_url or ""))
        query = parse_qs(parsed.query, keep_blank_values=True)
        error = query.get("error", [None])[0]
        if error:
            return {
                "error": error,
                "description": query.get("error_description", [""])[0],
            }
        return {
            "code": query.get("code", [""])[0],
            "state": query.get("state", [""])[0],
        }
    except Exception as exc:  # noqa: BLE001 - defensive parse of external input
        return {"error": "bad_callback", "description": str(exc)[:300]}


def _post_token(params: dict[str, str], request_json: RequestJson) -> dict[str, Any]:
    body = urlencode(params)
    last_error: Exception | None = None
    for attempt in range(1, 4):
        try:
            status, payload, raw = request_json(
                "POST",
                TOKEN_URL,
                body,
                headers={
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Accept": "application/json",
                },
                timeout=30,
            )
            break
        except Exception as exc:  # noqa: BLE001 - retry network errors
            last_error = exc
            if attempt == 3:
                raise RuntimeError(f"token 请求失败：{str(exc)[:200]}") from exc
    if not 200 <= int(status) < 300:
        raise RuntimeError(f"换取 token 失败：HTTP {status} {str(raw)[:300]}")
    data = payload if isinstance(payload, dict) else _parse_json(raw)
    if not isinstance(data, dict) or not data.get("access_token"):
        raise RuntimeError("token 响应里没有 access_token")
    return data


def exchange_code(code: str, verifier: str, request_json: RequestJson) -> dict[str, Any]:
    """Exchange an authorization code (with PKCE verifier) for tokens."""
    return _post_token(
        {
            "grant_type": "authorization_code",
            "client_id": CLIENT_ID,
            "code": str(code or ""),
            "redirect_uri": REDIRECT_URI,
            "code_verifier": str(verifier or ""),
        },
        request_json,
    )


def refresh_access_token(
    refresh_token: str,
    request_json: RequestJson,
    client_id: str = CLIENT_ID,
) -> dict[str, Any]:
    """Refresh an access token using a stored refresh token (no re-login)."""
    return _post_token(
        {
            "grant_type": "refresh_token",
            "refresh_token": str(refresh_token or ""),
            "client_id": str(client_id or CLIENT_ID),
        },
        request_json,
    )


def decode_jwt_payload(token: str) -> dict[str, Any] | None:
    """Decode (without verifying signature) the JWT payload segment."""
    try:
        parts = str(token or "").split(".")
        if len(parts) < 2:
            return None
        segment = parts[1].replace("-", "+").replace("_", "/")
        segment += "=" * (-len(segment) % 4)
        return json.loads(base64.b64decode(segment).decode("utf-8"))
    except Exception:  # noqa: BLE001 - defensive parse of external token
        return None


def _parse_json(raw: str) -> Any:
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None
