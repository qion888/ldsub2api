<div align="center">

![TIDEMARK](inc/tidemark-icon.png)

# TIDEMARK · Local LinkDong Monitor Console

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-20.19%2B%20%7C%2022%2B-5FA04E?logo=node.js&logoColor=white) ![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white) ![SQLite](https://img.shields.io/badge/SQLite-Local%20storage-003B57?logo=sqlite&logoColor=white) ![Version](https://img.shields.io/badge/Version-v3.0.0-f44d1b) ![License](https://img.shields.io/badge/License-Apache--2.0-slate)

**TIDEMARK · A local-first LinkDong storefront monitor and Sub2API workspace**

Price monitoring, price history, order lookup, and Sub2API account operations in one local workspace. Ready out of the box, with all data kept on your machine.

**QQ Community: 964974938** · Discussions, support, and release announcements

[Repository](https://github.com/qion888/ldsub2api) · [Windows Installer](#windows-desktop-app) · [Quick Start](#quick-start) · [Downloads](https://github.com/qion888/ldsub2api/releases) · [Issues](https://github.com/qion888/ldsub2api/issues)

[Features](#features) · [Screenshots](#screenshots) · [FAQ](#faq) · [Feedback](#feedback)

<p align="center">
  <a href="README.md"><b>中文</b></a> · <a href="README.en.md"><b>English</b></a>
</p>

</div>

---

## Overview

TIDEMARK combines product and store price monitoring, stock and quote trends, order lookup, official payment links, and Sub2API account operations in a single local workspace. Data is stored in a local SQLite database — no cloud service required. The interface is built on the Atlas component system and supports light/dark themes, typography, density, page margins, and motion preferences while keeping the default layout intact.

## Windows Desktop App

If you do not want to set up Python / Node.js, download `TIDEMARK-3.0.0-setup.exe` directly from [GitHub Releases](https://github.com/qion888/ldsub2api/releases).

| File | Description | Best for |
| ---- | ---- | ---- |
| `TIDEMARK-3.0.0-setup.exe` | **Installer** with optional install folder, Desktop / Start Menu shortcuts, and standard uninstall | Daily use (recommended) |
| `TIDEMARK-3.0.0-portable.exe` | Portable edition, no installation and no registry changes | USB drive / temporary PC |

**Highlights**

- **No environment setup**: all runtime components are bundled — no separate Python, Node.js, npm, or startup script needed. Just double-click.
- **Clean launch**: opens only the TIDEMARK application window, with no extra browser pop-ups and no internal addresses shown. All local services listen on `127.0.0.1` only and are not exposed to the network.
- **Local data**: stored in `%APPDATA%\TIDEMARK\monitor.db` (separate from `backend/monitor.db` used by the source edition). Browser verification profiles and logs live in the same folder. Uninstalling does not delete your data; to back up or migrate, simply copy that file.
- **Full feature set**: product monitoring, price history, order lookup, automatic captcha recognition, Sub2API login and one-click revive are all included. Interface available in Simplified Chinese and English.
- **Live proxy support**: login, OAuth export, and one-click revive require a Windows system proxy (VPN) to reach OpenAI / ChatGPT. Toggling your proxy takes effect immediately.

> Download the installer from **GitHub Releases** — no building required. The in-app **Version Info → Check for Updates** notifies you of new releases; simply install the new version over the old one and your data folder is preserved.

## Features

- **Product Overview**: aggregated quotes, category low prices, stock distribution, and monitored stores, with quick overview and one-click purchase.
- **Monitor Panel**: manage store and product monitoring tasks by store and category, with fetch status, stock, and repricing cadence.
- **Price History**: 5 / 7 / 30 / 90-day price and stock trends, interval averages, lowest prices, and historical details.
- **Store Insights**: store rankings, price trends, and category summaries.
- **Order Lookup**: search by contact info or order number, with automatic verification and order summaries.
- **Stock Refresh & Preorder**: top-bar **Refresh All**; only items with stock explicitly `0` enter preorder. Once the target is reached, one official order is created and its payment link saved.
- **Official Payment Links**: add in-stock items to the purchase list, enter contact info, lookup password, and payment channel, verify status/price/minimum quantity, then create an official order and open the payment page. Multiple items are ordered separately and payment is completed on the official page.
- **Sub2API One-Click Revive**: detects 401 / expired-authorization accounts, first tries Sub2API token refresh, then falls back to local credentials in the account vault to sign in and update in place (preserving groups and proxies). Scheduled automation only handles explicit 401/error accounts with complete credentials.
- **Account Vault & Login Relay**: supports `email`, `email----password` (no 2FA), and `email----password----2FA secret`; the same email updates credentials by default. Includes login relay, Codex OAuth export, and proxy pre-checks.
- **Automation Policy**: fixed proxy, import group dropdown, concurrency, priority, and Codex fingerprint convergence; policies are injected per request and written to logs.
- **Theme Studio**: appearance, typography, layout (compact / standard / spacious margins), and motion configured independently; preferences are stored locally only.
- **Version & Updates**: checks GitHub API for remote versions and releases, supports Git fast-forward updates and ZIP source updates, and automatically backs up the database and code before updating.

## Screenshots

All screenshots come from an isolated demo instance with `.invalid` mock data — no real accounts, orders, or credentials.

| Product Overview | Monitor Panel |
| ---- | ---- |
| ![Product Overview](inc/preview-overview.png) | ![Monitor Panel](inc/preview-monitor.png) |

| Price History | Store Insights |
| ---- | ---- |
| ![Price History](inc/preview-prices.png) | ![Store Insights](inc/preview-shops.png) |

| Order Lookup | Settings |
| ---- | ---- |
| ![Order Lookup](inc/preview-orders.png) | ![Settings](inc/preview-settings.png) |

<details>

<summary>Show Sub2API and account operation screens</summary>

| One-Click Revive | Scheduled Automation |
| ---- | ---- |
| ![One-Click Revive](inc/preview-revive.png) | ![Scheduled Automation](inc/preview-sub2api-automation.png) |

| JSON Push | Account List |
| ---- | ---- |
| ![JSON Push](inc/preview-sub2api-cards.png) | ![Account List](inc/preview-sub2api-accounts.png) |

| Sub2API Settings | Single Account Login |
| ---- | ---- |
| ![Sub2API Settings](inc/preview-sub2api-config.png) | ![Single Account Login](inc/preview-sub2api-login.png) |

| Batch Login | Authorization & Conversion |
| ---- | ---- |
| ![Batch Login](inc/preview-sub2api-login-batch.png) | ![Authorization & Conversion](inc/preview-sub2api-migration.png) |

| Account Vault | Activity Log |
| ---- | ---- |
| ![Account Vault](inc/preview-sub2api-vault.png) | ![Activity Log](inc/preview-sub2api-activity.png) |

</details>

## Directory Structure

```text
ldsub2api/
├── VERSION                      # Current version (3.0.0)
├── CHANGELOG.md                 # Release notes
├── README.md / README.en.md     # Documentation (Chinese / English)
├── start.cmd / start.ps1        # One-click Windows launch
├── start.sh                     # One-click macOS / Linux launch
├── backend/                     # Python local service and SQLite data
│   ├── main.py                  # HTTP service and routing entry
│   ├── requirements.txt         # Python dependencies
│   ├── monitor_core/            # Products, stores, snapshots, storefront APIs
│   ├── order_query/             # Order lookup and WAF browser verification
│   ├── sub2api/                 # Connection, import policy, revive cycle, proxy injection
│   ├── user/                    # Users, permissions, installation state
│   └── version_control/         # GitHub API version check, backup, updates
├── frontend/                    # React + Vite frontend
│   ├── index.html
│   ├── vite.config.js           # /api proxy to local backend
│   └── src/                     # Pages, Atlas components, illustrations, materials
├── login-engine/                # Node.js login and OAuth engine
│   ├── server.js                # Engine HTTP service
│   ├── lib/                     # Live proxy, OAuth, TOTP, Sub2API client
│   ├── services/                # Import and account services
│   └── public/                  # Built-in engine admin page
└── inc/                         # README icon and screenshots
```

## Requirements

- Windows PowerShell, or Bash on macOS / Linux
- Python 3.10+ (3.11–3.13 recommended for best dependency compatibility)
- Node.js 20.19+ or 22+, plus npm
- Microsoft Edge or Chrome on Windows (used automatically for store WAF and order verification)
- Internet access to install dependencies; the startup script checks and guides installation of missing packages. Services listen on `127.0.0.1` only.

## Quick Start

With **Python 3.10+** (3.11–3.13 recommended) and **Node.js 20.19+ / 22+** installed, start everything with one command. The script checks installed versions, warns if they are too old, and attempts to install a compatible version when missing.

### Windows

Double-click `start.cmd` in the project root, or run in PowerShell:

```powershell
.\start.cmd
```

It checks dependencies, starts the login engine + backend + frontend, and opens your browser.

### macOS / Linux

```bash
chmod +x ./start.sh
./start.sh
```

If Python or Node.js is missing, run `./start.sh --auto-install` and start again.

### After Startup

The terminal prints local addresses (ports shift automatically if occupied):

```text
TIDEMARK services started
Frontend:      http://127.0.0.1:5173
Backend API:   http://127.0.0.1:8000
Health check:  http://127.0.0.1:8000/api/health
Login engine:  http://127.0.0.1:8790   # included in the Windows one-click launch
```

Open the **Frontend** address in your browser. On first launch, choose a run mode and create an administrator account:

- **Personal mode**: single-user local use with the standard monitoring workflow.
- **Shared mode**: multi-user use with role-based feature access and an optional public registration toggle (when off, only admins can create users).

Version updates, Sub2API settings, and adding credentials to the account vault require an administrator account. Press `Ctrl+C` to stop the services; logs are in `.runtime/logs/`, and data is in `backend/monitor.db`.

> `start.sh` on macOS / Linux starts only the backend and frontend; the login engine is Windows-only. Sub2API login, OAuth export, and one-click revive require `start.cmd` on Windows.

<details>

<summary>Advanced startup options</summary>

**Windows flags**

```powershell
.\start.cmd -BootstrapOnly   # check and install dependencies only
.\start.cmd -SkipInstall     # skip dependency installation
.\start.cmd -NoBrowser       # do not open the browser automatically
```

**macOS / Linux flags**: `--auto-install`, `--bootstrap-only`, `--skip-install`, `--no-browser`, `--help`. Set `TIDEMARK_OPEN_BROWSER=0` to disable auto-opening the browser.

**Start components separately** (two terminals, useful for reading logs independently):

```powershell
# Windows
python .\backend\main.py
npm --prefix .\frontend install
npm --prefix .\frontend run dev -- --host 127.0.0.1 --port 5173
```

```bash
# macOS / Linux
python3 ./backend/main.py
npm --prefix ./frontend ci
npm --prefix ./frontend run dev -- --host 127.0.0.1 --port 5173
```

The frontend defaults to `http://127.0.0.1:5173/` and the backend to `http://127.0.0.1:8000`; Vite proxies `/api` to the backend. If you change the backend port manually, set `TIDEMARK_API_TARGET=http://127.0.0.1:<backend-port>`.

**Manual runtime installation** (Node.js includes npm):

```powershell
# Windows (winget)
winget install Python.Python.3.12
winget install OpenJS.NodeJS.LTS
```

```bash
# macOS (Homebrew)
brew install python@3.12 node

# Ubuntu / Debian (Node.js 22)
sudo apt update && sudo apt install -y python3 python3-venv python3-pip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

**Install project dependencies** (done automatically by the startup script; only needed for manual separate launches):

```powershell
# Windows
python -m pip install -r .\backend\requirements.txt
npm --prefix .\frontend install
```

```bash
# macOS / Linux
python3 -m pip install -r ./backend/requirements.txt
npm --prefix ./frontend ci
```

</details>

## Common Workflows

### Add a Store or Single Product (Monitor Panel → Add Monitor)

Open **Monitor Panel**; the form is at the top. Switch between **Entire Store** and **Single Product**, then enter the link and frequency.

> **Important: adding a store requires the full store URL**
>
> Under **Entire Store**, enter `https://wzyp.cn/shop/6SLJ548JX` (or `https://pay.ldxp.cn/shop/6SLJ548JX`). The trailing `6SLJ548JX` is the store token; **entering only `6SLJ548JX` or a product link will not work**. Under **Single Product**, enter a full product URL such as `https://wzyp.cn/item/b15aXEs`.

1. Choose **Entire Store** or **Single Product** and paste the matching URL. For a store you can optionally set a note, category, product type, and monitoring frequency; for a single product, a note and frequency.
2. Click **Sync Store** (store) or **Start Monitoring** (single product).
3. Check stock and status in the store summary or product catalog below; refresh individual rows or click **Refresh All** at the top.

### Set Up Preorder and Open a Payment Link

1. Select items whose stock is explicitly `0`, then set preorder quantity and check interval (1–86400 seconds).
2. Fill in contact info, lookup password, and payment channel in the purchase configuration on the right, then click **Save Configuration**.
3. Click **Verify & Open Payment Link** to check item status, price, minimum order quantity, and store info before the official order is created.

### Look Up Orders

1. In **Order Lookup**, search by contact info or order number and filter by status (Pending Payment / Paid / Closed / Refunded).
2. If store verification is required, complete the one-time check; results show an order summary and delivery content (card code / article / resource / entitlement).
3. For after-sales support, open a complaint from the order details, choose a reason, and upload evidence images.

### Price History and Store Insights

1. In **Price History**, pick 5 / 7 / 30 / 90 days to view price and stock trends, interval averages, lowest prices, and historical details.
2. In **Store Insights**, compare store rankings, price trends, and category summaries.

### Purchase List and Official Orders

1. In **Product Overview**, select in-stock items and add them to the purchase list; fill in contact info, lookup password, and payment channel, then save the configuration.
2. Verify item status, price, minimum order quantity, and store info to create the official order and open the payment page. Multiple items are ordered separately; payment happens on the official page and is never charged automatically.

### Sub2API Menu Reference

Sub2API submenu entries are administrator features by default (in shared mode, some can be opened in **System Settings**; **Authorization & Conversion** is always admin-only):

| Entry | Purpose |
| ---- | ---- |
| **JSON Push** | Verify card codes, download account files, and push to Sub2API manually or automatically; re-push past import records with the original parameters |
| **Scheduled Automation** | Manage 401 detection and login revive schedules, with **Run Now** for a manual cycle; only handles explicit 401/error accounts with complete credentials |
| **One-Click Revive** | View 401 / expired accounts and revive one or a selection; tries Sub2API refresh first, then local vault credentials to sign in and update in place, preserving groups and proxies |
| **Account List** | Query all accounts by name / status / platform; usage, groups, and selections affect this page only, and refreshing does not test accounts |
| **Sub2API Settings** | Configure service URL and admin key; set groups, proxy, concurrency, priority, retries, and Codex fingerprint convergence under **Groups & Import** |
| **Single Account Login** | Sign in one account and relay/import it to Sub2API, ideal for quick manual fixes |
| **Batch Login** | Sign in multiple accounts and relay/import them, with live task logs and browser steps; failed accounts can be added to the next run |
| **Authorization & Conversion** | Export OAuth authorization, relay Codex, verify and convert session files |
| **Account Vault** | Register emails one by one or in bulk (`email`, `email----password`, `email----password----2FA secret`); the same email updates credentials by default; search, compare selections, and jump to batch login inline |
| **Activity Log** | Line-by-line progress and errors for login, export, revive, and import tasks — check here first when troubleshooting |

### Configure Sub2API and One-Click Revive

1. Go to **Sub2API → Sub2API Settings**, enter the Sub2API URL and admin key, and save. Under **Groups & Import**, choose the import group, proxy, concurrency, and priority.
2. In **Sub2API → Account Vault**, add local credentials in one of the three formats; the same email updates credentials by default, and blank fields are not overwritten.
3. In **Sub2API → One-Click Revive**, view 401 / expired accounts and revive one or a selection; successful refresh or login revive preserves groups and proxies.
4. For unattended operation, enable **Scheduled Automation** and **Auto Revive 401** under **Sub2API → Scheduled Automation**, or use **Run Now** to trigger a cycle manually.
5. Track progress and results for login, export, and revive tasks in **Sub2API → Activity Log**.

**Login engine credits**: account login and 2FA session capability is provided by the bundled login engine, based on [chatgpt-2fa-session-manager](https://github.com/tswawa/chatgpt-2fa-session-manager). Thanks to the author for this engine.

### Themes and Updates

- Click **Theme Settings** (palette icon) in the top title bar to open Theme Studio and adjust colors, typography, density, margins, and motion. Changes inside the drawer are previews only — click **Done** to save; Cancel / Esc / backdrop click discards the draft.
- Click the **version number** at the bottom left of the sidebar to view local version, check GitHub for updates, apply an update, or roll back the last update. The version number is highlighted when an update is available.

## Proxy Notes

Login, OAuth export, and one-click revive need access to OpenAI / ChatGPT. The backend reads the Windows system proxy in real time on every request and injects it into the engine. If no proxy is enabled or the node is blocked, the task is stopped before launch with a clear proxy message. Use **Check Proxy** to inspect the current exit and connectivity.

> **Storefront WAF tip**: storefront fetching does not need a proxy. If the Aliyun WAF slider appears frequently, **turn off your proxy / VPN and wait a while** before trying again (risk flags do not clear instantly). Avoid repeatedly re-entering or triggering verification, as the storefront may restrict or block your IP.

## Local Configuration and Data

The runtime database is `backend/monitor.db`, created automatically on first launch, storing stores, products, snapshots, preorder tasks, and local settings. Account JSON is processed only during an import request and is never written to this database.

| Environment variable | Default | Purpose |
| ---- | ---- | ---- |
| `TIDEMARK_HOST` | `127.0.0.1` | Backend bind address |
| `TIDEMARK_PORT` | `8000` | Backend port |
| `TIDEMARK_FRONTEND_URL` | `http://127.0.0.1:5173/` | Backend root redirect URL |
| `TIDEMARK_DB_PATH` | `backend/monitor.db` | SQLite database path |
| `TIDEMARK_API_TARGET` | `http://127.0.0.1:8000` | Vite dev proxy target |
| `TIDEMARK_WAF_PROFILE_PATH` | `backend/waf-browser-profile` | Isolated browser profile for store WAF |
| `TIDEMARK_WAF_BROWSER_BINARY` | Auto-detect Edge/Chrome | Browser executable for WAF verification |
| `TIDEMARK_WAF_AUTO_VERIFY` | `1` | Attempt native slider once on Windows; `0` for manual verification |

## Version and Updates

- Local version is in `VERSION` at the project root; release notes are in `CHANGELOG.md`.
- **Version Info → Check for Updates** queries the GitHub API first (`commits/main`, `releases/latest`, `contents/VERSION?ref=main`), so it works without local Git — ideal for ZIP deployments. Git fast-forward updates require a clean working tree and a matching `origin`.
- Each release is preserved with a Tag + Release (e.g. `v2.1.3`, `v3.0.0`), so older builds can be downloaded anytime. The database and code are backed up automatically before updating, and the last update can be rolled back.
- After an update or rollback, restart the services to load the new code. If launched via `start.cmd` / `start.ps1`, click **Restart Service** from the sidebar version number or **System Settings → Version Info** (the page refreshes automatically once services are back). For manual Git pulls or ZIP overwrites, close and re-run the startup script.

| Environment variable | Default | Purpose |
| ---- | ---- | ---- |
| `TIDEMARK_UPDATE_REPOSITORY` | `https://github.com/qion888/ldsub2api.git` | GitHub update repository |
| `TIDEMARK_UPDATE_BRANCH` | `main` | Target branch allowed for updates |
| `TIDEMARK_UPDATE_REMOTE` | `origin` | Git remote name |
| `TIDEMARK_GITHUB_TOKEN` | empty | GitHub API token to raise rate limits |

## FAQ

| Symptom | Solution |
| ---- | ---- |
| "Invalid link format" when adding a store | Enter the full store URL, e.g. `https://wzyp.cn/shop/6SLJ548JX` — not just `6SLJ548JX` or a product URL |
| Ports are not 5173 / 8000 | Ports shift automatically when occupied; use the Frontend / Backend API addresses printed in the terminal |
| Desktop app does not open a browser | Expected — everything runs inside the app window; no browser or port address is needed |
| Desktop and source editions do not share data | Desktop uses `%APPDATA%\TIDEMARK\monitor.db`, source uses `backend/monitor.db`; stop services and copy the database file to migrate |
| "No system proxy detected" / "403 site_blocked" | Enable your VPN with a node that can reach OpenAI / ChatGPT, then confirm the exit with **Check Proxy** |
| An account shows "missing credentials" in One-Click Revive | Complete credentials in Account Vault as `email----password----2FA secret`; missing any field prevents auto-revive |
| Store fetch requires verification | Try the native slider once on Windows; if it fails, verify manually or check `TIDEMARK_WAF_AUTO_VERIFY` |
| WAF slider appears frequently | Turn off your proxy / VPN and wait a while (risk flags do not clear instantly), and avoid repeatedly re-entering verification or the storefront may restrict or block your IP |
| Login / import / revive task fails | Check line-by-line errors in **Sub2API → Activity Log**; confirm the proxy exit with **Check Proxy** |
| Back up or migrate data | Stop the services and copy `backend/monitor.db`; updates also back up the database and code automatically |
| No login engine on macOS / Linux | `start.sh` launches backend + frontend only; Sub2API login, OAuth, and one-click revive require `start.cmd` on Windows |
| Which actions need admin rights | Version updates, Sub2API settings, and adding vault credentials; the first admin created during setup can change the run mode in System Settings |

## Feedback

- [GitHub Issues](https://github.com/qion888/ldsub2api/issues) — report bugs, suggest features, or ask about updates.
- **QQ Community: 964974938** — casual discussion and quick questions.
- When reporting, include your version, OS, reproduction steps, and relevant logs from `.runtime/logs/`. **Never paste real account passwords, 2FA secrets, order data, or database files.**

## Support the Project

If TIDEMARK helps you, consider giving the [GitHub repository](https://github.com/qion888/ldsub2api) a **Star**, sharing it with friends, or opening an [Issue](https://github.com/qion888/ldsub2api/issues).

## License

[Apache License 2.0](LICENSE)
