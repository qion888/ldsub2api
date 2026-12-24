"""Dedicated browser session for order-query WAF challenges.

The monitor and order lookup flows intentionally use separate managers and
profiles.  A monitor verification may be running while a buyer is solving an
order lookup challenge; sharing the driver would mix cookies and requests.
"""

from __future__ import annotations

import hashlib
import http.client
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
from http.cookiejar import Cookie
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

# Keep imports explicit here instead of importing the service module (which
# would create a service/manager cycle during application startup).
from monitor_core.storefront import (
    ALLOWED_HOST,
    ALLOWED_HOSTS,
    WAF_MARKERS,
    WafChallengeRequired,
    is_waf_response,
    waf_proxy_config,
)

from .client import ORDER_LIST_PATH, normalize_order_list
from .errors import OrderQueryInputError, OrderQuerySessionExpired


class OrderQueryBrowserVerificationManager:
    """Open an isolated browser, let the user solve Aliyun WAF, then replay one order query."""

    WAF_LEASE_SECONDS = 900
    KEEPALIVE_SECONDS = 15
    READY_OBSERVATIONS = 2
    MAX_COMPLETION_REPLAYS = 2
    _WAF_COOKIE_MARKERS = (
        "acw_",
        "aliyun",
        "captcha",
        "cdn_sec",
        "server_session",
        "ssxmod_",
        "waf",
    )
    _VISITOR_ID = re.compile(r"[A-Za-z0-9_-]{6,80}")

    def __init__(
        self,
        *,
        sessions: Any,
        waf_markers: tuple[bytes, ...] = WAF_MARKERS,
        profile_path: Path,
    ) -> None:
        self._sessions = sessions
        self._waf_markers = waf_markers
        self._profile_path = profile_path
        self.lock = threading.Lock()
        self.driver: Any = None
        self.browser_process: Any = None
        self.browser_name: str | None = None
        self.browser_mode: str | None = None
        self._active_profile_path: Path | None = None
        self._browser_initial_url = f"https://wzyp.cn/order"
        self._keepalive_stop = threading.Event()
        self._keepalive_thread: threading.Thread | None = None
        self.session_id: str | None = None
        self.keywords: str | None = None
        self.request: dict[str, int] | None = None
        self._challenge_dom_seen = False
        self._challenge_cookie_baseline = ""
        self._last_cookie_count = 0
        self._challenge_window_handle: str | None = None
        self._challenge_observation = ""
        self._challenge_observation_count = 0
        self._challenge_ready = False
        self._completion_replays = 0

    @staticmethod
    def _validated_request(data: Any) -> dict[str, Any]:
        if not isinstance(data, dict):
            raise OrderQueryInputError("WAF 验证参数必须是 JSON 对象")
        keywords = str(data.get("keywords") or "").strip()
        session_id = str(data.get("session_id") or "").strip()
        if not keywords or len(keywords) > 160:
            raise OrderQueryInputError("WAF 验证缺少有效的查询内容")
        if not session_id or len(session_id) < 16 or len(session_id) > 128:
            raise OrderQueryInputError("WAF 验证缺少有效的查询会话")
        try:
            status = int(data.get("status", 999))
            page = int(data.get("page", 1))
            page_size = int(data.get("page_size", 10))
        except (TypeError, ValueError) as exc:
            raise OrderQueryInputError("WAF 验证的订单分页参数无效") from exc
        if status not in {999, 0, 1, 2, 3}:
            raise OrderQueryInputError("WAF 验证的订单状态筛选无效")
        if page < 1 or page > 1000 or page_size < 1 or page_size > 50:
            raise OrderQueryInputError("WAF 验证的订单分页参数超出范围")
        return {
            "session_id": session_id,
            "keywords": keywords,
            "status": status,
            "page": page,
            "page_size": page_size,
        }

    @staticmethod
    def _payload(session: Any, request: dict[str, Any]) -> dict[str, Any]:
        return {
            "status": request["status"],
            "current": request["page"],
            "pageSize": request["page_size"],
            "keywords": request["keywords"],
            "ticket": session.ticket,
        }

    def _is_waf_html(self, text: str) -> bool:
        raw = str(text or "").encode("utf-8", "ignore")
        # A normal /order document can include the Aliyun SDK, so the mere
        # presence of ``aliyunCaptcha`` in a script is not proof of a live
        # challenge. Require a challenge marker or an explicit message.
        lowered = raw.lower()
        if any(marker.lower() in lowered for marker in (b"waf_nc", b"u_atoken", b"aliyuncaptcha-sliding-slider")):
            return True
        if b'id="aliyuncaptcha' in lowered or b"id='aliyuncaptcha" in lowered or b'class="aliyuncaptcha' in lowered or b"class='aliyuncaptcha" in lowered:
            return True
        if re.search(rb"<[^>]+(?:id|class)\\s*=\\s*['\"][^'\"]*aliyuncaptcha[^'\"]*", raw, re.IGNORECASE):
            return True
        text_lower = str(text or "").lower()
        if any(term in text_lower for term in ("滑块验证", "人机验证", "验证失败", "human verification", "captcha challenge")):
            return True
        return "403 forbidden" in text_lower and any(
            term in text_lower for term in ("aliyun", "waf", "captcha", "验证")
        )

    @staticmethod
    def _same_top_level_url(actual: str, expected: str) -> bool:
        """Match the canonical first-party page without query/hash noise."""
        try:
            actual_url = urlparse(str(actual or ""))
            expected_url = urlparse(str(expected or ""))
        except ValueError:
            return False
        return (
            actual_url.scheme.lower(),
            (actual_url.hostname or "").lower(),
            actual_url.port,
            actual_url.path.rstrip("/"),
        ) == (
            expected_url.scheme.lower(),
            (expected_url.hostname or "").lower(),
            expected_url.port,
            expected_url.path.rstrip("/"),
        )

    def _close(self) -> None:
        keepalive_stop, keepalive_thread = self._keepalive_stop, self._keepalive_thread
        self._keepalive_stop = threading.Event()
        self._keepalive_thread = None
        keepalive_stop.set()
        if keepalive_thread is not None and keepalive_thread is not threading.current_thread():
            keepalive_thread.join(timeout=2)
        driver, self.driver = self.driver, None
        browser_process, self.browser_process = self.browser_process, None
        active_profile, self._active_profile_path = self._active_profile_path, None
        self.browser_name = None
        self.browser_mode = None
        self.session_id = None
        self.keywords = None
        self.request = None
        self._challenge_window_handle = None
        self._challenge_dom_seen = False
        self._challenge_cookie_baseline = ""
        self._last_cookie_count = 0
        self._challenge_observation = ""
        self._challenge_observation_count = 0
        self._challenge_ready = False
        self._completion_replays = 0
        if driver is not None:
            try:
                driver.quit()
            except Exception:
                pass
            service_process = getattr(getattr(driver, "service", None), "process", None)
            self._terminate_process(service_process)
        self._terminate_process(browser_process)
        if active_profile is not None:
            # 复用固定浏览器配置目录以保留已验证的 Cookie/历史，并避免每次
            # 删除数百个临时文件触发受限环境的批量删除保护。仅清理残留锁文件。
            self._clear_profile_locks(active_profile)

    @staticmethod
    def _clear_profile_locks(profile_path: Path) -> None:
        for name in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
            try:
                (profile_path / name).unlink(missing_ok=True)
            except OSError:
                pass

    @staticmethod
    def _terminate_process(process: Any) -> None:
        if process is None:
            return
        try:
            if process.poll() is not None:
                return
            if sys.platform == "win32" and getattr(process, "pid", None):
                subprocess.run(
                    ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                )
                process.wait(timeout=3)
                return
            process.terminate()
            process.wait(timeout=3)
        except Exception:
            try:
                process.kill()
            except Exception:
                pass

    def _start_keepalive(self, session: Any) -> None:
        self._keepalive_stop.set()
        stop = threading.Event()
        self._keepalive_stop = stop

        def keepalive() -> None:
            while not stop.wait(self.KEEPALIVE_SECONDS):
                try:
                    self._sessions.renew(session, ttl_seconds=self.WAF_LEASE_SECONDS)
                except Exception:
                    return

        self._keepalive_thread = threading.Thread(
            target=keepalive,
            name="order-query-waf-keepalive",
            daemon=True,
        )
        self._keepalive_thread.start()

    def _browser_order(self) -> list[str]:
        requested = os.environ.get("TIDEMARK_WAF_BROWSER", "auto").strip().lower()
        if requested not in {"", "auto"}:
            aliases = {"google-chrome": "chrome", "msedge": "edge"}
            requested = aliases.get(requested, requested)
            if requested not in {"edge", "chrome", "chromium", "firefox"}:
                raise RuntimeError("TIDEMARK_WAF_BROWSER must be auto, edge, chrome, chromium, or firefox")
            return [requested]
        if sys.platform.startswith("linux"):
            return ["chrome", "chromium", "edge", "firefox"]
        if sys.platform == "darwin":
            return ["chrome", "edge", "firefox"]
        return ["edge", "chrome", "chromium", "firefox"]

    @staticmethod
    def _available_port() -> int:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
            listener.bind(("127.0.0.1", 0))
            return int(listener.getsockname()[1])

    @staticmethod
    def _browser_executable(browser: str) -> Path | None:
        env_name = "TIDEMARK_WAF_EDGE_BINARY" if browser == "edge" else "TIDEMARK_WAF_CHROME_BINARY"
        configured = os.environ.get(env_name, "").strip()
        if configured:
            candidate = Path(configured).expanduser()
            return candidate if candidate.is_file() else None

        names = {
            "edge": ("msedge", "microsoft-edge", "microsoft-edge-stable"),
            "chrome": ("chrome", "google-chrome", "google-chrome-stable"),
            "chromium": ("chromium", "chromium-browser"),
        }[browser]
        for name in names:
            resolved = shutil.which(name)
            if resolved:
                return Path(resolved)

        candidates: list[Path] = []
        if sys.platform == "win32":
            roots = [
                os.environ.get("PROGRAMFILES(X86)"),
                os.environ.get("PROGRAMFILES"),
                os.environ.get("LOCALAPPDATA"),
            ]
            suffixes = (
                (("Microsoft", "Edge", "Application", "msedge.exe"),)
                if browser == "edge"
                else (
                    ("Google", "Chrome", "Application", "chrome.exe"),
                    ("Chromium", "Application", "chrome.exe"),
                )
            )
            candidates.extend(
                Path(root).joinpath(*suffix)
                for root in roots if root
                for suffix in suffixes
            )
        elif sys.platform == "darwin":
            candidates.extend({
                "edge": [Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")],
                "chrome": [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")],
                "chromium": [Path("/Applications/Chromium.app/Contents/MacOS/Chromium")],
            }[browser])
        return next((candidate for candidate in candidates if candidate.is_file()), None)

    def _chromium_command(
        self,
        browser: str,
        executable: Path,
        port: int,
        initial_url: str,
        proxy: dict[str, Any] | None = None,
    ) -> list[str]:
        profile_path = self._active_profile_path or self._profile_path
        command = [
            str(executable),
            f"--remote-debugging-port={port}",
            "--remote-debugging-address=127.0.0.1",
            f"--user-data-dir={profile_path}",
            "--profile-directory=Default",
            "--start-maximized",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-dev-shm-usage",
            "--lang=zh-CN",
        ]
        if browser == "edge":
            command.append("--disable-features=EdgeFirstRunExperience")
        proxy = proxy or waf_proxy_config()
        if proxy["mode"] == "direct":
            command.append("--no-proxy-server")
        elif proxy.get("server"):
            command.append(f"--proxy-server={proxy['server']}")
        command.append(initial_url)
        return command

    @staticmethod
    def _read_cdp_json(port: int, path: str) -> Any:
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=0.35)
        try:
            connection.request("GET", path)
            response = connection.getresponse()
            payload = json.loads(response.read().decode("utf-8", "replace"))
            if response.status != 200:
                raise RuntimeError(f"browser debugger returned HTTP {response.status}")
            return payload
        finally:
            connection.close()

    @classmethod
    def _cdp_has_initial_target(cls, targets: Any, initial_url: str) -> bool:
        expected = urlparse(initial_url)
        for target in targets if isinstance(targets, list) else []:
            if not isinstance(target, dict) or target.get("type") != "page":
                continue
            actual = urlparse(str(target.get("url") or ""))
            if expected.scheme in {"http", "https"} and (
                actual.scheme.lower() == expected.scheme.lower()
                and (actual.hostname or "").lower() == (expected.hostname or "").lower()
                and actual.port == expected.port
            ):
                return True
        return False

    @classmethod
    def _wait_for_cdp(cls, port: int, process: Any, initial_url: str) -> None:
        deadline = time.monotonic() + 15.0
        last_error = "browser did not expose its local debugger"
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError("browser exited before its local debugger was ready")
            try:
                version = cls._read_cdp_json(port, "/json/version")
                targets = cls._read_cdp_json(port, "/json/list")
                if isinstance(version, dict) and version.get("webSocketDebuggerUrl") and cls._cdp_has_initial_target(
                    targets, initial_url
                ):
                    return
                last_error = "browser debugger is ready but the initial page target is still loading"
            except Exception as exc:
                last_error = str(exc)[:120]
            time.sleep(0.1)
        raise RuntimeError(f"browser local debugger did not become ready: {last_error}")

    @staticmethod
    def _prepare_attached_chromium(driver: Any) -> None:
        source = """
        for (const key of Object.getOwnPropertyNames(window)) {
          if (/^cdc_[A-Za-z0-9]+_(Array|Object|Promise|Proxy|Symbol|JSON|Window)$/.test(key)) {
            try { delete window[key]; } catch (_) {}
          }
        }
        try {
          Object.defineProperty(Navigator.prototype, 'webdriver', {
            get: () => undefined,
            configurable: true,
          });
        } catch (_) {}
        """
        driver.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {"source": source})
        driver.execute_script(source)

    @staticmethod
    def _apply_firefox_proxy(options: Any, proxy: dict[str, Any]) -> None:
        if proxy["mode"] == "system":
            options.set_preference("network.proxy.type", 5)
        elif proxy["mode"] == "direct":
            options.set_preference("network.proxy.type", 0)
        else:
            options.set_preference("network.proxy.type", 1)
            options.set_preference("network.proxy.http", proxy["host"])
            options.set_preference("network.proxy.http_port", proxy["port"])
            options.set_preference("network.proxy.ssl", proxy["host"])
            options.set_preference("network.proxy.ssl_port", proxy["port"])
            options.set_preference("network.proxy.share_proxy_settings", True)

    def _create_driver(self) -> tuple[Any, str]:
        try:
            from selenium import webdriver
            from selenium.webdriver.chrome.options import Options as ChromeOptions
            from selenium.webdriver.edge.options import Options as EdgeOptions
            from selenium.webdriver.firefox.options import Options as FirefoxOptions
        except ImportError as exc:
            raise RuntimeError(
                "缺少浏览器验证组件，请执行 python -m pip install -r backend/requirements.txt"
            ) from exc

        self._profile_path.mkdir(parents=True, exist_ok=True)
        proxy = waf_proxy_config()
        errors: list[str] = []
        for browser in self._browser_order():
            driver: Any = None
            process: Any = None
            profile_path = self._profile_path / "session"
            profile_path.mkdir(parents=True, exist_ok=True)
            self._clear_profile_locks(profile_path)
            try:
                self._active_profile_path = profile_path
                if browser in {"edge", "chrome", "chromium"}:
                    executable = self._browser_executable(browser)
                    if executable is None:
                        raise RuntimeError("browser executable was not found")
                    port = self._available_port()
                    popen_kwargs: dict[str, Any] = {
                        "stdin": subprocess.DEVNULL,
                        "stdout": subprocess.DEVNULL,
                        "stderr": subprocess.DEVNULL,
                    }
                    if sys.platform == "win32":
                        popen_kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                    else:
                        popen_kwargs["start_new_session"] = True
                    process = subprocess.Popen(
                        self._chromium_command(browser, executable, port, self._browser_initial_url, proxy),
                        **popen_kwargs,
                    )
                    self._wait_for_cdp(port, process, self._browser_initial_url)
                    options = EdgeOptions() if browser == "edge" else ChromeOptions()
                    options.debugger_address = f"127.0.0.1:{port}"
                    driver = webdriver.Edge(options=options) if browser == "edge" else webdriver.Chrome(options=options)
                    self._prepare_attached_chromium(driver)
                    self.browser_process = process
                    self.browser_mode = "native_cdp"
                else:
                    options = FirefoxOptions()
                    options.add_argument("-profile")
                    options.add_argument(str(profile_path))
                    options.set_preference("intl.accept_languages", "zh-CN,zh")
                    self._apply_firefox_proxy(options, proxy)
                    driver = webdriver.Firefox(options=options)
                    self.browser_mode = "webdriver"
                return driver, browser
            except Exception as exc:
                if driver is not None:
                    try:
                        driver.quit()
                    except Exception:
                        pass
                self._terminate_process(process)
                if self.browser_process is process:
                    self.browser_process = None
                self._clear_profile_locks(profile_path)
                self._active_profile_path = None
                errors.append(f"{browser}: {str(exc)[:120]}")
        detail = "; ".join(errors) or "no browser candidates"
        if sys.platform.startswith("linux") and not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
            detail += "; Linux needs a graphical session (DISPLAY/WAYLAND_DISPLAY) for the interactive challenge"
        raise RuntimeError(f"无法启动 WAF 验证浏览器（{detail}）")

    @staticmethod
    def _is_storefront_cookie_domain(value: Any) -> bool:
        domain = str(value or "").strip().lstrip(".").lower()
        if domain in ALLOWED_HOSTS:
            return True
        # The payment host also legitimately receives cookies scoped to the
        # parent ldxp.cn domain. Do not broaden this to arbitrary suffixes.
        return any(
            allowed.count(".") >= 2 and domain == allowed.split(".", 1)[1]
            for allowed in ALLOWED_HOSTS
        )

    @classmethod
    def _seed_browser_cookies(cls, driver: Any, client: Any) -> None:
        for cookie in client.cookie_jar:
            domain = str(cookie.domain or ALLOWED_HOST).lstrip(".")
            if not cls._is_storefront_cookie_domain(domain):
                continue
            value: dict[str, Any] = {
                "name": str(cookie.name),
                "value": str(cookie.value),
                "path": str(cookie.path or "/"),
                "secure": bool(cookie.secure),
            }
            if cookie.expires:
                value["expiry"] = int(cookie.expires)
            # Selenium rejects a leading dot on some Edge versions; the
            # host-only domain is sufficient because the APIs share the host.
            try:
                driver.add_cookie(value)
            except Exception:
                continue

    @classmethod
    def _sync_browser_cookies(cls, driver: Any, client: Any) -> None:
        for raw in driver.get_cookies() or []:
            name = str(raw.get("name") or "").strip()
            if not name:
                continue
            domain = str(raw.get("domain") or ALLOWED_HOST).lstrip(".")
            if not cls._is_storefront_cookie_domain(domain):
                continue
            path = str(raw.get("path") or "/")
            expiry = raw.get("expiry")
            try:
                expiry = int(expiry) if expiry is not None else None
            except (TypeError, ValueError):
                expiry = None
            # Aliyun may issue a host-only cookie on wzyp.cn while the legacy
            # API client starts on pay.ldxp.cn. Mirror first-party cookies to
            # both official hosts for the resumed HTTP request.
            domains = {domain}
            if domain in ALLOWED_HOSTS:
                domains.update(ALLOWED_HOSTS)
            for cookie_domain in domains:
                cookie = Cookie(
                    version=0,
                    name=name,
                    value=str(raw.get("value") or ""),
                    port=None,
                    port_specified=False,
                    domain=cookie_domain,
                    domain_specified=True,
                    domain_initial_dot=False,
                    path=path,
                    path_specified=True,
                    secure=bool(raw.get("secure")),
                    expires=expiry,
                    discard=expiry is None,
                    comment=None,
                    comment_url=None,
                    rest={"HttpOnly": bool(raw.get("httpOnly"))},
                    rfc2109=False,
                )
                client.cookie_jar.set_cookie(cookie)

    @classmethod
    def _browser_visitor_id(cls, driver: Any, client: Any) -> str:
        """Use the visitor id created by the official page, not a new id."""
        visitor_id = ""
        try:
            visitor_id = str(driver.execute_script(
                "try { return window.localStorage.getItem('visitorId') || ''; } catch (_) { return ''; }"
            ) or "").strip()
        except Exception:
            visitor_id = ""
        if not cls._VISITOR_ID.fullmatch(visitor_id):
            visitor_id = str(getattr(client, "visitor_id", "") or "").strip()
            if not cls._VISITOR_ID.fullmatch(visitor_id):
                visitor_id = ""
            if visitor_id:
                try:
                    driver.execute_script(
                        "try { localStorage.setItem('visitorId', arguments[0]); } catch (_) {}",
                        visitor_id,
                    )
                except Exception:
                    pass
        if visitor_id:
            try:
                setter = getattr(client, "set_browser_context", None)
                if callable(setter):
                    setter(visitor_id=visitor_id)
                else:
                    client.visitor_id = visitor_id
            except Exception:
                pass
        return visitor_id

    @classmethod
    def _sync_browser_context(cls, driver: Any, client: Any) -> None:
        """Copy cookies and browser identity into the lookup HTTP client."""
        cls._sync_browser_cookies(driver, client)
        user_agent = ""
        host = ""
        try:
            user_agent = str(driver.execute_script("return navigator.userAgent") or "").strip()
        except Exception:
            pass
        try:
            host = (urlparse(str(getattr(driver, "current_url", "") or "")).hostname or "").lower()
        except Exception:
            host = ""
        visitor_id = cls._browser_visitor_id(driver, client)
        try:
            setter = getattr(client, "set_browser_context", None)
            if callable(setter):
                setter(host=host, user_agent=user_agent, visitor_id=visitor_id)
            else:
                if host in ALLOWED_HOSTS:
                    client.api_host = host
                if user_agent:
                    client.user_agent = user_agent
        except Exception:
            pass

    def _browser_request(
        self,
        driver: Any,
        session: Any,
        request: dict[str, Any],
        *,
        classify_business_waf: bool = True,
    ) -> dict[str, Any]:
        self._sync_browser_context(driver, session.client)
        visitor_id = self._browser_visitor_id(driver, session.client)
        driver.set_script_timeout(30)
        result = driver.execute_async_script(
            """
            const payload = arguments[0];
            const visitorId = arguments[1];
            const done = arguments[arguments.length - 1];
            fetch('/shopApi/Order/list', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Accept': 'application/json, text/plain, */*',
                'Content-Type': 'application/json',
                'Visitorid': visitorId
              },
              body: JSON.stringify(payload)
            }).then(async response => done({
              status: response.status,
              content_type: response.headers.get('content-type') || '',
              text: await response.text()
            })).catch(error => done({error: String(error)}));
            """,
            self._payload(session, request),
            visitor_id,
        )
        if not isinstance(result, dict) or result.get("error"):
            raise RuntimeError(str((result or {}).get("error") or "浏览器订单请求失败")[:200])
        text = str(result.get("text") or "")
        raw = text.encode("utf-8", "ignore")
        status = int(result.get("status") or 200)
        content_type = str(result.get("content_type") or "")
        if is_waf_response(raw, content_type=content_type, status=status):
            raise WafChallengeRequired(text[:512_000])
        try:
            payload = json.loads(text)
        except json.JSONDecodeError as exc:
            raise RuntimeError("浏览器会话仍未返回订单 JSON") from exc
        if not isinstance(payload, dict):
            raise RuntimeError("浏览器会话返回的订单数据格式无效")
        message = str(payload.get("msg") or payload.get("message") or "").lower()
        if classify_business_waf and payload.get("code") not in (1, "1") and any(
            marker in message for marker in ("人机验证", "滑块", "captcha", "human verification", "验证失败")
        ):
            raise WafChallengeRequired(message[:512_000])
        return payload

    def _browser_probe_captcha(self, driver: Any, session: Any) -> dict[str, Any]:
        """Probe the captcha endpoint in the interactive browser context.

        The initial WAF response can happen before the OCR flow receives a
        ticket. A browser request at this point is enough to load Aliyun's
        challenge and, after completion, leave its verification cookie in the
        same context that the resumed urllib session will use.
        """
        visitor_id = self._browser_visitor_id(driver, session.client)
        driver.set_script_timeout(30)
        result = driver.execute_async_script(
            """
            const visitorId = arguments[0];
            const done = arguments[arguments.length - 1];
            fetch('/shopApi/Common/captchaStart', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Accept': 'application/json, text/plain, */*',
                'Content-Type': 'application/json',
                ...(visitorId ? {'Visitorid': visitorId} : {})
              },
              body: JSON.stringify({code: ''})
            }).then(async response => done({
              status: response.status,
              content_type: response.headers.get('content-type') || '',
              text: await response.text()
            })).catch(error => done({error: String(error)}));
            """,
            visitor_id,
        )
        if not isinstance(result, dict) or result.get("error"):
            raise RuntimeError(str((result or {}).get("error") or "浏览器验证码请求失败")[:200])
        text = str(result.get("text") or "")
        try:
            status = int(result.get("status") or 0)
        except (TypeError, ValueError):
            status = None
        content_type = str(result.get("content_type") or "")
        if is_waf_response(text.encode("utf-8", "ignore"), content_type=content_type, status=status):
            raise WafChallengeRequired(text[:512_000])
        try:
            payload = json.loads(text)
        except json.JSONDecodeError as exc:
            raise RuntimeError("浏览器验证码接口返回了无法解析的数据") from exc
        if not isinstance(payload, dict):
            raise RuntimeError("浏览器验证码接口返回的数据格式无效")
        message = str(payload.get("msg") or payload.get("message") or "").lower()
        if payload.get("code") not in (1, "1") and any(
            marker in message for marker in ("人机验证", "滑块", "captcha", "human verification", "验证失败")
        ):
            raise WafChallengeRequired(message[:512_000])
        return payload

    @classmethod
    def _cookie_fingerprint(cls, cookies: Any) -> str:
        selected: list[tuple[str, str, str, str]] = []
        for raw in cookies if isinstance(cookies, list) else []:
            if not isinstance(raw, dict):
                continue
            name = str(raw.get("name") or "").strip()
            if not any(marker in name.lower() for marker in cls._WAF_COOKIE_MARKERS):
                continue
            selected.append((
                name,
                str(raw.get("domain") or ""),
                str(raw.get("path") or "/"),
                str(raw.get("value") or ""),
            ))
        if not selected:
            return ""
        encoded = json.dumps(sorted(selected), ensure_ascii=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    @staticmethod
    def _browser_snapshot(driver: Any) -> tuple[str, str, list[dict[str, Any]]]:
        handles = getattr(driver, "window_handles", None)
        if handles is not None and not list(handles):
            raise RuntimeError("browser window is closed")
        current_url = str(getattr(driver, "current_url", "") or "")
        page_source = str(getattr(driver, "page_source", "") or "")
        getter = getattr(driver, "get_cookies", None)
        cookies = getter() if callable(getter) else []
        return current_url, page_source, cookies if isinstance(cookies, list) else []

    def _challenge_is_visible(self, driver: Any, page_source: str) -> bool:
        script = """
        const bodyText = (document.body && document.body.innerText || '').toLowerCase();
        if (/验证成功|校验成功|success/.test(bodyText)) return false;
        const selectors = [
          '#aliyunCaptcha', '[id*="aliyunCaptcha"]', '[class*="aliyunCaptcha"]',
          '#nc_1_wrapper', '.nc_wrapper', '.nc-container', '[class*="sliding-slider"]'
        ];
        return selectors.some(selector => Array.from(document.querySelectorAll(selector)).some(element => {
          const style = window.getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0
            && rect.width > 1 && rect.height > 1;
        }));
        """
        try:
            visible = driver.execute_script(script)
        except Exception:
            visible = None
        return bool(visible) if isinstance(visible, bool) else self._is_waf_html(page_source)

    def _reset_challenge_observation(self, cookies: Any) -> None:
        self._challenge_dom_seen = True
        self._challenge_cookie_baseline = self._cookie_fingerprint(cookies)
        self._challenge_window_handle = getattr(self.driver, "current_window_handle", None)
        self._challenge_observation = ""
        self._challenge_observation_count = 0
        self._challenge_ready = False

    def _select_verified_window(self, driver: Any) -> bool:
        """Follow a manually opened tab that has completed the challenge."""
        if not self._challenge_dom_seen:
            return False
        handles = getattr(driver, "window_handles", None)
        switcher = getattr(getattr(driver, "switch_to", None), "window", None)
        if not handles or not callable(switcher):
            return False
        try:
            handles = list(handles)
        except TypeError:
            return False
        original = getattr(driver, "current_window_handle", None)
        for handle in handles:
            try:
                switcher(handle)
                current_url, page_source, cookies = self._browser_snapshot(driver)
                challenge_visible = self._challenge_is_visible(driver, page_source)
                page_cleared = (
                    self._same_top_level_url(current_url, self._browser_initial_url)
                    and not self._is_waf_html(page_source)
                    and not challenge_visible
                )
                cookie_fingerprint = self._cookie_fingerprint(cookies)
                cookie_changed = (
                    bool(cookie_fingerprint)
                    and cookie_fingerprint != self._challenge_cookie_baseline
                    and not challenge_visible
                )
                # A page-cleared state is sufficient only for the tab that
                # displayed the challenge. A newly opened normal /order tab
                # must prove it carried a changed WAF cookie; otherwise it is
                # just an unverified page and would trigger a repeat challenge.
                is_challenge_window = handle == self._challenge_window_handle
                if cookie_changed or (page_cleared and is_challenge_window):
                    return True
            except Exception:
                continue
        if original is not None:
            try:
                switcher(original)
            except Exception:
                pass
        return False

    def _observe_challenge(self, driver: Any) -> bool:
        self._select_verified_window(driver)
        current_url, page_source, cookies = self._browser_snapshot(driver)
        self._last_cookie_count = len(cookies)
        challenge_visible = self._challenge_is_visible(driver, page_source)
        has_challenge_markup = self._is_waf_html(page_source)
        if challenge_visible or (has_challenge_markup and not self._challenge_dom_seen):
            self._reset_challenge_observation(cookies)
            return False
        if not self._challenge_dom_seen:
            return False
        page_cleared = (
            self._challenge_dom_seen
            and self._same_top_level_url(current_url, self._browser_initial_url)
            and not has_challenge_markup
            and getattr(driver, "current_window_handle", None) == self._challenge_window_handle
        )
        cookie_fingerprint = self._cookie_fingerprint(cookies)
        observation = (
            "page_cleared"
            if page_cleared
            else f"verified_cookie:{cookie_fingerprint}"
            if cookie_fingerprint and cookie_fingerprint != self._challenge_cookie_baseline and not challenge_visible
            else ""
        )
        if observation and observation == self._challenge_observation:
            self._challenge_observation_count += 1
        elif observation:
            self._challenge_observation = observation
            self._challenge_observation_count = 1
        else:
            self._challenge_observation = ""
            self._challenge_observation_count = 0
        self._challenge_ready = self._challenge_observation_count >= self.READY_OBSERVATIONS
        return self._challenge_ready

    def _render_challenge(self, driver: Any, html_text: str, session: Any, request: dict[str, Any]) -> dict[str, Any]:
        if callable(getattr(driver, "get", None)):
            return self._render_challenge_native(driver, html_text, session, request)
        if driver is None:
            raise RuntimeError("订单 WAF 验证浏览器不可用")
        try:
            # Keep the challenge request identical to the protected API. A
            # form POST changes the content type and can bind the slider to a
            # different request fingerprint.
            driver.execute_script(
                """
                const endpoint = arguments[0];
                const payload = arguments[1];
                fetch(endpoint, {
                  method: 'POST',
                  credentials: 'include',
                  headers: {
                    'Accept': 'application/json, text/plain, */*',
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify(payload)
                }).then(async response => {
                  const text = await response.text();
                  const contentType = response.headers.get('content-type') || '';
                  if (contentType.toLowerCase().includes('text/html') || /aliyun|captcha|滑块|人机验证/i.test(text)) {
                    document.open('text/html', 'replace');
                    document.write(text);
                    document.close();
                    try { history.replaceState({}, '', endpoint); } catch (_) {}
                    return;
                  }
                  document.open('text/html', 'replace');
                  document.write('<pre id="order-waf-response"></pre>');
                  document.close();
                  const output = document.getElementById('order-waf-response');
                  if (output) output.textContent = text;
                }).catch(() => {
                  // Some Aliyun challenge pages disallow XHR/fetch from the
                  // interstitial document (the browser reports TypeError:
                  // Failed to fetch). Fall back to a top-level POST so the
                  // challenge is loaded by navigation and keeps its own
                  // cookies and fingerprint context.
                  const form = document.createElement('form');
                  form.method = 'POST';
                  form.action = endpoint;
                  form.enctype = 'application/x-www-form-urlencoded';
                  form.style.display = 'none';
                  for (const [name, value] of Object.entries(payload)) {
                    const input = document.createElement('input');
                    input.type = 'hidden';
                    input.name = name;
                    input.value = String(value ?? '');
                    form.appendChild(input);
                  }
                  document.body.appendChild(form);
                  form.submit();
                });
                """,
                f"{self._browser_initial_url.split('/order', 1)[0]}{ORDER_LIST_PATH}",
                self._payload(session, request),
            )
            _current_url, page_source, cookies = self._browser_snapshot(driver)
            self._reset_challenge_observation(cookies)
            # A completed document is normally available by this point. Keep
            # the post-navigation cookies as the baseline if the challenge is
            # already visible, so the initial WAF cookie is not mistaken for
            # proof that a person completed the slider.
            if self._challenge_is_visible(driver, page_source) or self._is_waf_html(page_source):
                self._reset_challenge_observation(cookies)
        except Exception as exc:
            self._close()
            raise RuntimeError("无法在独立浏览器中显示订单 WAF 验证页") from exc
        return {
            "status": "awaiting_verification",
            "detail": "请在已打开的独立浏览器窗口完成阿里云滑块，完成后页面会自动继续查询",
            "browser": self.browser_name,
            "session_id": session.session_id,
            "expires_in": self._sessions.renew(session, ttl_seconds=self.WAF_LEASE_SECONDS),
            "waf_request": {
                "keywords": request["keywords"],
                "status": request["status"],
                "page": request["page"],
                "page_size": request["page_size"],
            },
        }

    def _render_challenge_native(self, driver: Any, html_text: str, session: Any, request: dict[str, Any]) -> dict[str, Any]:
        try:
            current_url, page_source, cookies = self._browser_snapshot(driver)
            parsed_current = urlparse(current_url)
            protected_api_page = parsed_current.path.rstrip("/") == ORDER_LIST_PATH
            keep_existing_challenge = (
                parsed_current.hostname in ALLOWED_HOSTS
                and self._is_waf_html(page_source)
                and not protected_api_page
            )
            challenge_html = str(html_text or "")
            if challenge_html.lstrip().startswith("<") and self._is_waf_html(challenge_html):
                # Keep the WAF response in the first-party document. Navigating
                # away from a challenge returned by the protected POST drops
                # its one-time token and makes a valid slider solve fail.
                driver.execute_script(
                    """
                    const html = arguments[0];
                    document.open('text/html', 'replace');
                    document.write(html);
                    document.close();
                    try { history.replaceState({}, '', '/order'); } catch (_) {}
                    """,
                    challenge_html,
                )
                _current_url, page_source, cookies = self._browser_snapshot(driver)
            elif not keep_existing_challenge:
                driver.get(self._browser_initial_url)
                _current_url, page_source, cookies = self._browser_snapshot(driver)
            self._reset_challenge_observation(cookies)
        except Exception as exc:
            self._close()
            raise RuntimeError("order WAF challenge page could not be opened") from exc
        return {
            "status": "awaiting_verification",
            "detail": "请在已打开的独立浏览器窗口完成阿里云滑块，完成后页面会自动继续查询",
            "browser": self.browser_name,
            "browser_mode": self.browser_mode,
            "session_id": session.session_id,
            "expires_in": self._sessions.renew(session, ttl_seconds=self.WAF_LEASE_SECONDS),
            "waf_request": {
                "keywords": request["keywords"],
                "status": request["status"],
                "page": request["page"],
                "page_size": request["page_size"],
            },
        }

    def _resume_search(self, session: Any, request: dict[str, Any]) -> dict[str, Any]:
        """Return control to the service when WAF happened before ticket creation."""
        self._sync_browser_context(self.driver, session.client)
        response = {
            "status": "verified",
            "resume_search": True,
            "session_id": session.session_id,
            "expires_in": self._sessions.remaining(session),
            "verification": {"status": "verified", "mode": "browser", "attempts": 0, "cookie_count": self._last_cookie_count},
            "waf_request": {
                "keywords": request["keywords"],
                "status": request["status"],
                "page": request["page"],
                "page_size": request["page_size"],
            },
        }
        self._close()
        return response

    def _save_result(self, session: Any, request: dict[str, Any], result: dict[str, Any]) -> None:
        cached = {
            "orders": result["orders"],
            "pagination": result["pagination"],
        }
        with session.lock:
            session.remember_orders(cached["orders"])
            if self._sessions.cache_seconds:
                session.store_cache(
                    (request["status"], request["page"], request["page_size"]),
                    cached,
                    self._sessions.now() + self._sessions.cache_seconds,
                )

    def _success(self, session: Any, request: dict[str, Any], result: dict[str, Any]) -> dict[str, Any]:
        self._sync_browser_context(self.driver, session.client)
        self._save_result(session, request, result)
        response = {
            "status": "success",
            "session_id": session.session_id,
            "expires_in": self._sessions.remaining(session),
            "verification": {"status": "verified", "mode": "browser", "attempts": 0, "cookie_count": self._last_cookie_count},
            **result,
        }
        self._close()
        return response

    def start(self, data: Any) -> dict[str, Any]:
        request = self._validated_request(data)
        with self.lock:
            self._close()
            try:
                session = self._sessions.get(request["session_id"], request["keywords"])
            except OrderQuerySessionExpired:
                self._close()
                raise
            self._sessions.renew(session, ttl_seconds=self.WAF_LEASE_SECONDS)
            driver: Any = None
            try:
                driver, self.browser_name = self._create_driver()
                self.driver = driver
                self.session_id = session.session_id
                self.keywords = request["keywords"]
                self.request = {key: request[key] for key in ("status", "page", "page_size")}
                self._start_keepalive(session)
                driver.get(self._browser_initial_url)
                self._seed_browser_cookies(driver, session.client)
                # Cookies must be added after the first navigation, then reload
                # so the browser request sees the verified urllib session.
                driver.get(self._browser_initial_url)
                if self._is_waf_html(driver.page_source):
                    return self._render_challenge(driver, driver.page_source, session, request)
                if not session.ticket:
                    try:
                        self._browser_probe_captcha(driver, session)
                    except WafChallengeRequired as exc:
                        return self._render_challenge(driver, str(exc), session, request)
                    try:
                        # Captcha creation and order listing can be protected
                        # by different edge rules. Probe the actual protected
                        # order endpoint too, so a successful captcha probe
                        # does not falsely tell the UI that the query can
                        # resume while the list API is still challenged.
                        self._browser_request(driver, session, request, classify_business_waf=False)
                    except WafChallengeRequired as exc:
                        return self._render_challenge(driver, str(exc), session, request)
                    except Exception:
                        # A missing ticket is expected to produce a business
                        # response; the resumed service flow will create the
                        # ticket and perform the real query.
                        pass
                    return self._resume_search(session, request)
                payload = self._browser_request(driver, session, request)
                normalized = normalize_order_list(payload, page=request["page"], page_size=request["page_size"])
                return self._success(session, request, normalized)
            except WafChallengeRequired as exc:
                return self._render_challenge(driver, str(exc), session, request)
            except OrderQuerySessionExpired:
                self._close()
                raise
            except Exception as exc:
                self._close()
                raise RuntimeError(f"订单浏览器验证启动失败：{str(exc)[:160]}") from exc

    def status(self, data: Any) -> dict[str, Any]:
        """Inspect the challenge page without replaying the protected API."""
        request = self._validated_request(data)
        with self.lock:
            if self.driver is None or self.session_id != request["session_id"] or self.keywords != request["keywords"]:
                raise RuntimeError("没有等待完成的订单浏览器验证会话")
            try:
                session = self._sessions.get(request["session_id"], request["keywords"])
                self._sessions.renew(session, ttl_seconds=self.WAF_LEASE_SECONDS)
            except OrderQuerySessionExpired:
                self._close()
                raise
            driver = self.driver
            try:
                ready = self._observe_challenge(driver)
                return {
                    "status": "ready" if ready else "awaiting_verification",
                    "ready": ready,
                    "browser": self.browser_name,
                    "expires_in": self._sessions.remaining(session),
                    "cookie_count": self._last_cookie_count,
                }
            except OrderQuerySessionExpired:
                self._close()
                raise
            except Exception as exc:
                self._close()
                raise RuntimeError(f"订单浏览器验证窗口已关闭：{str(exc)[:160]}") from exc

    def complete(self, data: Any) -> dict[str, Any]:
        request = self._validated_request(data)
        with self.lock:
            if self.driver is None or self.session_id != request["session_id"] or self.keywords != request["keywords"]:
                raise RuntimeError("没有等待完成的订单浏览器验证会话")
            expected = self.request or {}
            if any(expected.get(key) != request[key] for key in ("status", "page", "page_size")):
                raise OrderQueryInputError("订单浏览器验证上下文已变化，请重新发起验证")
            session = self._sessions.get(request["session_id"], request["keywords"])
            try:
                self._sessions.renew(session, ttl_seconds=self.WAF_LEASE_SECONDS)
            except OrderQuerySessionExpired:
                self._close()
                raise
            driver = self.driver
            try:
                if not session.ticket:
                    if not self._challenge_ready:
                        return {
                            "status": "awaiting_verification",
                            "ready": False,
                            "browser": self.browser_name,
                            "expires_in": self._sessions.remaining(session),
                            "cookie_count": self._last_cookie_count,
                        }
                    return self._resume_search(session, request)
                if not self._challenge_ready:
                    return {
                        "status": "awaiting_verification",
                        "ready": False,
                        "browser": self.browser_name,
                        "expires_in": self._sessions.remaining(session),
                        "cookie_count": self._last_cookie_count,
                    }
                if self._completion_replays >= self.MAX_COMPLETION_REPLAYS:
                    self._close()
                    raise RuntimeError("订单 WAF 验证重放次数已用尽，请重新发起查询")
                self._completion_replays += 1
                # Keep the verified document and its JS state intact. Reloading
                # the order page here can issue a fresh WAF challenge and
                # invalidate a one-time slider token before the replay runs.
                payload = self._browser_request(driver, session, request)
                normalized = normalize_order_list(payload, page=request["page"], page_size=request["page_size"])
                return self._success(session, request, normalized)
            except WafChallengeRequired as exc:
                return self._render_challenge(driver, str(exc), session, request)
            except OrderQuerySessionExpired:
                self._close()
                raise
            except Exception as exc:
                self._close()
                raise RuntimeError(f"订单浏览器验证同步失败：{str(exc)[:160]}") from exc


__all__ = ["OrderQueryBrowserVerificationManager"]
