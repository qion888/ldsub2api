"""Dependency-free TOTP (RFC 6238) helpers.

Ported from the reference project's ``lib/totp.js``.  Supports Base32 secrets,
``otpauth://`` URIs, and ``secret=...`` fragments.  Uses only the standard
library so no new dependency is required.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import struct
import time
from typing import Any
from urllib.parse import urlparse, parse_qs

ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"


def normalize_secret(secret: str) -> str:
    """Extract and normalize a Base32 secret from raw/otpauth input."""
    value = str(secret or "").strip()
    if value.lower().startswith("otpauth://"):
        parsed = parse_otpauth(value)
        return parsed.get("secret", "") if parsed else ""
    match = re.search(r"[?&]secret=([^&]+)", value, re.IGNORECASE)
    if match:
        from urllib.parse import unquote
        value = unquote(match.group(1))
    return re.sub(r"[\s\-]", "", value).rstrip("=").upper()


def base32_decode(secret: str) -> bytes:
    value = normalize_secret(secret)
    if not value:
        raise ValueError("空的 TOTP 密钥")
    bits = 0
    accumulator = 0
    out = bytearray()
    for char in value:
        index = ALPHABET.find(char)
        if index == -1:
            raise ValueError(f"无效的 Base32 密钥字符: {char}")
        accumulator = (accumulator << 5) | index
        bits += 5
        if bits >= 8:
            out.append((accumulator >> (bits - 8)) & 0xFF)
            bits -= 8
    return bytes(out)


def parse_otpauth(uri: str) -> dict[str, Any] | None:
    try:
        parsed = urlparse(str(uri or ""))
        if parsed.scheme.lower() != "otpauth":
            return None
        query = parse_qs(parsed.query, keep_blank_values=True)
        secret = re.sub(r"\s", "", query.get("secret", [""])[0]).upper()
        digits = int(query.get("digits", ["6"])[0] or 6)
        period = int(query.get("period", ["30"])[0] or 30)
        algorithm = query.get("algorithm", ["SHA1"])[0].upper().replace("-", "")
        label = (parsed.path or "").lstrip("/")
        from urllib.parse import unquote
        return {
            "secret": secret,
            "digits": digits or 6,
            "period": period or 30,
            "algorithm": algorithm,
            "label": unquote(label),
            "issuer": query.get("issuer", [""])[0],
        }
    except Exception:  # noqa: BLE001 - defensive parse of external input
        return None


def generate(secret: str, *, digits: int = 6, period: int = 30, at: float | None = None) -> str:
    """Generate a TOTP code for the given time (epoch milliseconds)."""
    digits = int(digits or 6)
    period = int(period or 30)
    timestamp = (time.time() * 1000) if at is None else float(at)
    counter = int(timestamp // 1000 // period)
    key = base32_decode(secret)
    message = struct.pack(">Q", counter)
    digest = hmac.new(key, message, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = (
        ((digest[offset] & 0x7F) << 24)
        | (digest[offset + 1] << 16)
        | (digest[offset + 2] << 8)
        | digest[offset + 3]
    )
    return str(code % (10 ** digits)).zfill(digits)


def remaining(period: int = 30) -> int:
    """Seconds left in the current TOTP window."""
    period = int(period or 30)
    import math
    elapsed_ms = (time.time() * 1000) % (period * 1000)
    return math.ceil((period * 1000 - elapsed_ms) / 1000)


def random_secret(byte_count: int = 20) -> str:
    """Generate a random Base32 secret (160-bit by default)."""
    raw = __import__("secrets").token_bytes(max(1, int(byte_count)))
    bits = 0
    accumulator = 0
    out: list[str] = []
    for byte in raw:
        accumulator = (accumulator << 8) | byte
        bits += 8
        while bits >= 5:
            out.append(ALPHABET[(accumulator >> (bits - 5)) & 31])
            bits -= 5
    if bits > 0:
        out.append(ALPHABET[(accumulator << (5 - bits)) & 31])
    return "".join(out)
