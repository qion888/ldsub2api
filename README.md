<div align="center">

![TIDEMARK](inc/tidemark-icon.png)

# TIDEMARK · 链动小铺本地监控台

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-20.19%2B%20%7C%2022%2B-5FA04E?logo=node.js&logoColor=white) ![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white) ![SQLite](https://img.shields.io/badge/SQLite-本地持久化-003B57?logo=sqlite&logoColor=white) ![Version](https://img.shields.io/badge/Version-v3.0.0-f44d1b) ![License](https://img.shields.io/badge/License-Apache--2.0-slate)

**潮标 TIDEMARK · 本地优先的链动小铺监控与 Sub2API 工作台**

链动小铺价格监控、价格记录、订单查询与 Sub2API 账号运营的本地工作台；开箱即用，数据留在本机。

**QQ 交流群：964974938** · 使用交流、问题反馈与版本通知

[平台](https://github.com/qion888/ldsub2api) · [电脑版安装包](#电脑版安装包windows) · [使用文档](#快速开始) · [版本下载](https://github.com/qion888/ldsub2api/releases) · [问题反馈](https://github.com/qion888/ldsub2api/issues)

[核心功能](#核心功能) · [界面预览](#界面预览) · [常见问题](#常见问题) · [问题反馈](#问题反馈)

<p align="center">
  <a href="README.md"><b>中文</b></a> · <a href="README.en.md"><b>English</b></a>
</p>

</div>

---

## 项目概述

TIDEMARK（链动小铺本地监控台）把商品与店铺价格监控、库存与报价趋势、订单查询、官方支付链接以及 Sub2API 账号运营整合在同一本地工作台。数据保存在本机 SQLite，不依赖云端服务；前端基于 Atlas 组件体系，支持明暗主题、字阶、内容密度、页面边距与动效偏好，默认保持原版排版。

## 电脑版安装包（Windows）

不想配置 Python / Node 环境？直接从 [GitHub Releases](https://github.com/qion888/ldsub2api/releases) 下载 `TIDEMARK-3.0.0-setup.exe` 即可。

| 文件 | 说明 | 适合 |
| ---- | ---- | ---- |
| `TIDEMARK-3.0.0-setup.exe` | **安装版**，可选安装目录，创建桌面 / 开始菜单快捷方式，支持正常卸载 | 日常安装（推荐） |
| `TIDEMARK-3.0.0-portable.exe` | 便携版，免安装、不写注册表 | U 盘 / 临时电脑 |

**电脑版特点**

- **免环境配置**：内置全部运行组件，**无需单独安装 Python、Node.js 或 npm**，也不用执行 `start.cmd`，双击即用。
- **纯净启动**：打开只显示 TIDEMARK 应用窗口，**不会额外弹出浏览器或显示内部服务地址**；所有本地服务仅监听 `127.0.0.1`，不对外网开放。
- **数据本地保存**：数据保存在 `%APPDATA%\TIDEMARK\monitor.db`（与源码版 `backend/monitor.db` 相互独立），浏览器验证配置、运行日志也都在该目录下；卸载安装包不会自动删除用户数据，备份或迁移直接复制该文件即可。
- **功能完整**：商品监控、价格记录、订单查询、验证码自动识别、Sub2API 登录与一键复活等功能全部保留；界面提供简体中文与英文。
- **代理实时生效**：需要访问 OpenAI / ChatGPT 的登录、OAuth 导出与一键复活功能仍依赖 Windows 系统代理（梯子），开关梯子即时生效。

> 请直接从 **GitHub Releases** 下载对应版本的安装包，无需自行打包。应用内「版本信息 → 检查更新」会提示新版本，下载新安装包覆盖安装即可，数据目录保持不变。

## 核心功能

- **商品总览**：聚合商品报价、分类最低价、库存分布与监控店铺，支持快速总览与一键购买。
- **监控面板**：按店铺与商品分类管理监控任务，查看抓取状态、库存与调价节奏。
- **价格记录**：5 天 / 7 天 / 30 天 / 90 天价格与库存趋势，支持区间均价、最低价与历史明细。
- **店铺行情**：店铺排行、价格走势与分类汇总。
- **订单查询**：按联系方式或订单号查询，支持自动验证并展示订单摘要。
- **库存刷新与自动预购**：顶部「全部刷新」统一刷新；仅库存明确为 `0` 的商品进入预购，达到目标后只创建一次官方订单并保存支付链接。
- **官方支付链接**：将在售商品加入购买清单，填写联系方式与查询密码，核对状态、价格、起购数量后创建官方订单并打开支付页；多商品需分别下单，付款在官方页完成。
- **Sub2API 一键复活**：检测 401 / 掉授权账号，先尝试 Sub2API 续期，失败则用账号仓库中的本地凭证登录并原地更新（保留分组与代理）；定时自动化只处理 401/error 且凭证齐全的账号。
- **账号仓库与登录回传**：支持邮箱、邮箱----密码（无 2FA）、邮箱----密码----2FA 密钥三种格式，同名邮箱默认更新凭证；登录回传、Codex OAuth 导出与代理前置检查。
- **自动化分配策略**：固定代理、导入分组下拉、账号并发、优先级、Codex 指纹收敛；导入策略随请求实时注入引擎并写入日志。
- **主题工作台**：外观、排版、布局（含页面边距收紧 / 标准 / 宽松）、动效独立配置，偏好仅本机保存。
- **版本与更新**：优先通过 GitHub API 读取远端版本与 Release，支持 Git 快进更新与 ZIP 源码包更新，更新前自动备份数据库和代码。

## 界面预览

以下截图均来自独立演示实例的 `.invalid` 模拟数据，不含真实账号、订单或凭据。

| 商品总览                              | 监控面板                             |
| --------------------------------- | -------------------------------- |
| ![商品总览](inc/preview-overview.png) | ![监控面板](inc/preview-monitor.png) |

| 价格记录                            | 店铺行情                           |
| ------------------------------- | ------------------------------ |
| ![价格记录](inc/preview-prices.png) | ![店铺行情](inc/preview-shops.png) |

| 订单查询                            | 系统设置                              |
| ------------------------------- | --------------------------------- |
| ![订单查询](inc/preview-orders.png) | ![系统设置](inc/preview-settings.png) |

<details>

<summary>展开 Sub2API 与账号运营界面</summary>

| 一键复活                            | 定时自动化                                        |
| ------------------------------- | -------------------------------------------- |
| ![一键复活](inc/preview-revive.png) | ![定时自动化](inc/preview-sub2api-automation.png) |

| JSON 推送                                   | 账号列表                                      |
| ----------------------------------------- | ----------------------------------------- |
| ![JSON 推送](inc/preview-sub2api-cards.png) | ![账号列表](inc/preview-sub2api-accounts.png) |

| Sub2API 设置                                    | 单账号登录                                   |
| --------------------------------------------- | --------------------------------------- |
| ![Sub2API 设置](inc/preview-sub2api-config.png) | ![单账号登录](inc/preview-sub2api-login.png) |

| 批量登录                                         | 授权与转换工作台                                    |
| -------------------------------------------- | ------------------------------------------- |
| ![批量登录](inc/preview-sub2api-login-batch.png) | ![授权与转换](inc/preview-sub2api-migration.png) |

| 账号仓库                                   | 运行日志                                      |
| -------------------------------------- | ----------------------------------------- |
| ![账号仓库](inc/preview-sub2api-vault.png) | ![运行日志](inc/preview-sub2api-activity.png) |

</details>

## 目录结构

```text
ldsub2api/
├── VERSION                      # 当前版本号（3.0.0）
├── CHANGELOG.md                 # 版本变更说明
├── start.cmd / start.ps1        # Windows 一键启动
├── start.sh                     # macOS / Linux 一键启动
├── backend/                     # Python 本地服务与 SQLite 数据
│   ├── main.py                  # HTTP 服务与路由入口
│   ├── requirements.txt         # Python 依赖
│   ├── monitor_core/            # 商品、店铺、快照与店铺接口
│   ├── order_query/             # 订单查询与 WAF 浏览器校验
│   ├── sub2api/                 # 连接、导入策略、复活周期与代理注入
│   ├── user/                    # 用户、权限与安装状态
│   └── version_control/         # GitHub API 版本检查、备份与更新
├── frontend/                    # React + Vite 前端
│   ├── index.html
│   ├── vite.config.js           # /api 代理到本机后端
│   └── src/                     # 页面、Atlas 组件、插画与材质
├── login-engine/                # Node.js 登录与 OAuth 引擎
│   ├── server.js                # 引擎 HTTP 服务
│   ├── lib/                     # 实时代理、OAuth、TOTP、Sub2API 客户端
│   ├── services/                # 导入服务与账号服务
│   └── public/                  # 引擎自带管理页
└── inc/                         # README 白釉图标与界面截图
```

## 运行要求

- Windows PowerShell，或 macOS / Linux 的 Bash；
- Python 3.10+（推荐 3.11–3.13，依赖兼容性最稳）；
- Node.js 20.19+ 或 22+，以及 npm；
- Windows 上建议已安装 Microsoft Edge 或 Chrome，供店铺 WAF 与订单查询验证时自动调用；
- 可联网安装依赖；启动脚本会自动检查并引导安装缺失依赖；服务默认只监听 `127.0.0.1`，不对外网开放。

## 快速开始

准备 **Python 3.10+**（推荐 3.11–3.13）和 **Node.js 20.19+ / 22+**，然后一行命令启动；启动脚本会自动检测已安装版本，版本过低会明确提示，缺失或过低时尝试自动安装兼容版本，也可手动安装（见下方折叠区）。

### Windows

双击项目根目录的 `start.cmd`（或在 PowerShell 中运行）：

```powershell
.\start.cmd
```

会自动检查依赖、启动登录引擎 + 后端 + 前端，并打开浏览器。

### macOS / Linux

```bash
chmod +x ./start.sh
./start.sh
```

若提示缺少 Python 或 Node.js，运行 `./start.sh --auto-install` 自动安装后再次启动。

### 启动后

终端会显示本机访问地址（端口被占用时会自动顺延）：

```text
TIDEMARK services started
Frontend:      http://127.0.0.1:5173
Backend API:   http://127.0.0.1:8000
Health check:  http://127.0.0.1:8000/api/health
Login engine:  http://127.0.0.1:8790   # Windows 一键启动包含登录引擎
```

在浏览器打开 **Frontend** 地址，首次进入按提示选择运行模式并创建管理员账号，即可开始使用：

- **自用模式**：本机单人使用，保留现有监控流程；
- **对外模式**：多人使用，按角色开放功能，可选「允许公开注册」（关闭后仅管理员可创建用户）。

版本更新、Sub2API 设置、账号仓库添加凭证等管理操作需要管理员账号。按 `Ctrl+C` 停止服务；日志在 `.runtime/logs/`，数据在本机 `backend/monitor.db`。

> macOS / Linux 的 `start.sh` 只启动后端与前端，不附带登录引擎；Sub2API 登录、OAuth 导出与一键复活需在 Windows 下运行 `start.cmd` 使用。

<details>

<summary>高级启动选项（分开启动 / 常用参数）</summary>

**Windows 可选参数**

```powershell
.\start.cmd -BootstrapOnly   # 仅检查并安装依赖
.\start.cmd -SkipInstall     # 跳过依赖安装
.\start.cmd -NoBrowser       # 不自动打开浏览器
```

**macOS / Linux 可选参数**：`--auto-install`、`--bootstrap-only`、`--skip-install`、`--no-browser`、`--help`。设置 `TIDEMARK_OPEN_BROWSER=0` 也可关闭自动打开浏览器。

**分开启动**（需要分别查看前后端日志时，打开两个终端）：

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

前端默认 `http://127.0.0.1:5173/`，后端默认 `http://127.0.0.1:8000`，Vite 自动把 `/api` 代理到后端；若手动改了后端端口，需设置 `TIDEMARK_API_TARGET=http://127.0.0.1:<backend-port>`。

**手动安装运行环境**（Node.js 自带 npm；不想让启动脚本自动安装时）：

```powershell
# Windows（winget）
winget install Python.Python.3.12
winget install OpenJS.NodeJS.LTS
```

```bash
# macOS（Homebrew）
brew install python@3.12 node

# Ubuntu / Debian（Node.js 22）
sudo apt update && sudo apt install -y python3 python3-venv python3-pip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

**安装项目依赖**（启动脚本会自动执行；仅手动分开启动时才需要）：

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

## 常用操作流程

### 添加整店 / 单商品（监控面板 → 添加监控）

进入 **监控面板**，页面顶部就是「添加监控」表单，先用「整店 / 单商品」切换类型，再填链接与频率。

> **重要：添加整店必须填写完整的店铺链接**
>
> 切换到「整店」后，在「店铺链接」里填 `https://wzyp.cn/shop/6SLJ548JX`（或 `https://pay.ldxp.cn/shop/6SLJ548JX`）。链接末尾的 `6SLJ548JX` 就是店铺地址（店铺 Token）；**只填 `6SLJ548JX` 这一串或商品链接都无法识别**。切换到「单商品」时，在「商品链接」填 `https://wzyp.cn/item/b15aXEs` 这样的完整商品链接。

1. 选择「整店」或「单商品」，粘贴对应链接；整店可按需填写备注、商品分类、商品类型与监控频率，单商品可填备注与监控频率。
2. 点击「同步店铺」（整店）或「开始监控」（单商品）提交。
3. 在下方店铺汇总或商品目录查看库存与状态，可按行刷新或点击顶部「全部刷新」。

### 设置预购与打开支付链接

1. 勾选库存明确为 `0` 的商品，设置预购数量与检查间隔（1–86400 秒）。
2. 在右侧购买配置填写联系方式、查询密码与支付渠道，点击「保存配置」。
3. 点击「核对并打开支付链接」，核对商品状态、价格、起购数量和店铺信息后创建官方订单。

### 查询订单

1. 在「订单查询」按联系方式或订单号搜索，可按订单状态（待付款 / 已付款 / 已关闭 / 已退款）筛选。
2. 遇到店铺验证时按提示完成一次校验，查询结果会展示订单摘要与交付内容（卡密 / 文章 / 资源 / 权益）。
3. 需要售后时可在订单详情发起投诉，按提示选择原因并上传凭证图片。

### 查看价格记录与店铺行情

1. 在 **价格记录** 选择 5 / 7 / 30 / 90 日区间，查看商品的价格与库存趋势、区间均价、最低价和历史明细。
2. 在 **店铺行情** 查看店铺排行、价格走势与分类汇总，用于对比不同店铺的报价节奏。

### 购买清单与官方下单

1. 在 **商品总览** 勾选在售商品并加入购买清单，填写联系方式、查询密码与支付渠道后保存配置。
2. 核对商品状态、价格、起购数量和店铺信息后创建官方订单并打开支付页；多商品需分别下单，付款在官方页完成，不会自动扣款。

### Sub2API 菜单速览

Sub2API 二级菜单默认均为管理员功能（对外模式可在「系统设置」按需开放部分操作；「授权与转换」始终仅管理员可用），包含以下入口，均沿用项目统一组件与样式：

| 入口 | 用途 |
| ---- | ---- |
| **JSON 推送** | 核验卡密、下载账号文件并推送到 Sub2API，支持手动 / 自动推送；导入记录可按原参数重新推送，按「分组与导入」的实时策略分配 |
| **定时自动化** | 管理 401 检测与登录复活计划，可「立即检查」手动触发一轮；只处理明确 401/error 且凭证齐全的账号，失败账号下轮继续尝试 |
| **一键复活** | 查看 401 / 掉授权账号并单个或勾选批量复活；优先尝试 Sub2API 续期，失败再用账号仓库本地凭证登录并原地更新，保留分组与代理 |
| **账号列表** | 按名称 / 状态 / 平台查询全部账号；用量、分组和勾选只作用于本页，刷新只读列表，不会测试账号 |
| **Sub2API 设置** | 配置服务地址与管理员密钥；在「分组与导入」设置分组、代理、账号并发、优先级、重试次数与 Codex 指纹收敛 |
| **单账号登录** | 登录单个账号并回传导入 Sub2API，适合临时补登 |
| **批量登录** | 批量登录账号并回传导入 Sub2API，实时同步任务日志与画面步骤，登录结果可「加入下次执行」 |
| **授权与转换** | 导出 OAuth 授权、回传 Codex、验证与转换会话文件 |
| **账号仓库** | 单个或批量登记邮箱，支持 `邮箱` / `邮箱----密码`（无 2FA）/ `邮箱----密码----2FA 密钥`，同名邮箱默认更新凭证；可按邮箱或远端 ID 查找、勾选对比、行内「登录」直达批量登录，密码与 2FA 状态按需查看 |
| **运行日志** | 查看登录、导出、复活与导入任务的逐行进度和报错，排查失败时先看这里 |

### 配置 Sub2API 与一键复活

1. 进入 **Sub2API → Sub2API 设置**，填写 Sub2API 地址与管理员密钥并保存；在「分组与导入」里选好导入分组、代理与账号并发、优先级。
2. 在 **Sub2API → 账号仓库** 添加本地凭证，支持三种格式，同名邮箱默认更新凭证、未填字段不覆盖。
3. 在 **Sub2API → 一键复活** 查看 401 / 掉授权账号并单个或勾选批量复活；续期成功或登录复活时会保留原有分组与代理。
4. 需要无人值守时在 **Sub2API → 定时自动化** 打开「开启定时自动化」与「自动复活 401」，可用「立即检查」手动触发一轮。
5. 登录、导出或复活任务的逐行进度与结果可在 **Sub2API → 运行日志** 查看，排查失败时先看这里的报错。

**账号登录引擎致谢**：账号登录与 2FA 会话能力由内置登录引擎提供，该引擎基于 [chatgpt-2fa-session-manager](https://github.com/tswawa/chatgpt-2fa-session-manager)，感谢这个项目提供的账号登录引擎。

### 调整主题与检查更新

- 点击页面顶部标题栏的**主题设置**（调色板图标）打开主题工作台，可调整配色、字体、内容密度、页面边距与动效；抽屉内只做预览，点「完成」才保存，取消 / Esc / 遮罩关闭会丢弃草稿。
- 点击侧栏左下角的**版本号**打开「版本信息」，可查看本地版本、检查 GitHub 远端更新、执行更新或回退最近一次更新；有可用更新时版本号会高亮提示。

## 代理说明

登录、OAuth 导出与一键复活需要访问 OpenAI / ChatGPT。后端每次请求实时读取 Windows 系统代理并注入引擎；未开启代理或节点被拒时，会在任务启动前拦下并给出代理提示。可用「检查代理」查看当前出口与连通性。

> **店铺 WAF 验证提示**：店铺抓取不需要代理。若频繁弹出阿里云 WAF 滑块验证，建议**关闭代理 / 梯子并稍后再试**（风险标记不会立刻消失）；完成验证后请勿频繁返回或反复触发验证，以免店铺限制或封禁 IP。

## 本地配置和数据

运行时数据库为 `backend/monitor.db`，首次启动自动创建，保存店铺、商品、快照、预购任务与本地配置；账号 JSON 只在导入请求期间处理，不写入该数据库。

| 环境变量                          | 默认值                           | 用途                            |
| ----------------------------- | ----------------------------- | ----------------------------- |
| `TIDEMARK_HOST`               | `127.0.0.1`                   | 后端监听地址                        |
| `TIDEMARK_PORT`               | `8000`                        | 后端监听端口                        |
| `TIDEMARK_FRONTEND_URL`       | `http://127.0.0.1:5173/`      | 后端根路径跳转地址                     |
| `TIDEMARK_DB_PATH`            | `backend/monitor.db`          | SQLite 数据库路径                  |
| `TIDEMARK_API_TARGET`         | `http://127.0.0.1:8000`       | Vite 开发代理目标                   |
| `TIDEMARK_WAF_PROFILE_PATH`   | `backend/waf-browser-profile` | 店铺 WAF 独立浏览器配置目录              |
| `TIDEMARK_WAF_BROWSER_BINARY` | 自动查找 Edge/Chrome              | WAF 验证浏览器可执行文件                |
| `TIDEMARK_WAF_AUTO_VERIFY`    | `1`                           | Windows 上尝试一次原生滑块操作；`0` 为手动验证 |


## 版本与更新

- 本地版本见根目录 `VERSION`；历史变更见 `CHANGELOG.md`。
- 「版本信息 → 检查更新」优先调用 GitHub API（`commits/main`、`releases/latest`、`contents/VERSION?ref=main`），不依赖本地 Git，适合 ZIP 部署用户；Git 快进更新仍需工作树干净且 `origin` 匹配。
- 每个正式版本以 Tag + Release 保留（如 `v2.1.3`、`v3.0.0`），旧版本可随时单独下载；更新前自动备份数据库与代码，并支持回退最近一次更新。
- 更新或回退完成后须重启服务以加载新代码：通过 `start.cmd` / `start.ps1` 启动时，可在侧栏版本号或「系统设置 → 版本信息」点「重启服务」自动完成（服务恢复后页面自动刷新）；若是手动拉取或下载 ZIP 覆盖，请关闭并重新运行启动脚本。

| 环境变量                         | 默认值                                        | 用途                   |
| ---------------------------- | ------------------------------------------ | -------------------- |
| `TIDEMARK_UPDATE_REPOSITORY` | `https://github.com/qion888/ldsub2api.git` | GitHub 更新仓库          |
| `TIDEMARK_UPDATE_BRANCH`     | `main`                                     | 允许自动更新的目标分支          |
| `TIDEMARK_UPDATE_REMOTE`     | `origin`                                   | Git 远端名称             |
| `TIDEMARK_GITHUB_TOKEN`      | 空                                          | GitHub API 令牌，提高访问限额 |

## 常见问题

| 现象                                   | 处理                                                                   |
| ------------------------------------ | -------------------------------------------------------------------- |
| 添加整店提示链接格式无效                         | 必须填完整的店铺链接，如 `https://wzyp.cn/shop/6SLJ548JX`，不能只填 `6SLJ548JX` 或商品链接 |
| 启动后端口不是 5173 / 8000                  | 端口被占用时脚本会自动顺延，以终端打印的 Frontend / Backend API 地址为准                     |
| 电脑版打开后没有弹出浏览器 | 这是正常的，所有功能都在应用窗口内完成，不需要打开浏览器或输入任何端口地址                             |
| 电脑版和源码版数据不互通                    | 电脑版数据在 `%APPDATA%\TIDEMARK\monitor.db`，源码版在 `backend/monitor.db`；迁移时停止服务后复制数据库文件即可 |
| 导入或复活提示「未检测到系统代理」/「403 site_blocked」 | 先开启梯子，并使用可正常访问 OpenAI / ChatGPT 的节点，再用「检查代理」确认出口                     |
| 一键复活里账号显示「缺凭证」                       | 在账号仓库按 `邮箱----密码----2FA 密钥` 补齐凭证；缺任一项都不会自动复活                         |
| 店铺抓取需要验证                             | 在 Windows 上可尝试一次原生滑块；失败时改用手动验证，或检查 `TIDEMARK_WAF_AUTO_VERIFY`        |
| 频繁弹出 WAF 滑块验证                        | 建议关闭代理 / 梯子并稍后再试（风险标记不会立刻消失），不要频繁返回或反复触发验证，以免店铺限制或封禁 IP        |
| 登录 / 导入 / 复活任务失败                       | 到 **Sub2API → 运行日志** 查看逐行报错；代理被拒请先用「检查代理」确认出口                         |
| 想备份或迁移数据                             | 停止服务后复制 `backend/monitor.db` 即可；版本更新前系统也会自动备份数据库与代码                  |
| macOS / Linux 下没有登录引擎                | `start.sh` 仅启动后端与前端；Sub2API 登录、OAuth 与一键复活需在 Windows 下用 `start.cmd`  |
| 哪些功能需要管理员权限                          | 版本更新、Sub2API 设置、账号仓库添加凭证等；首次安装创建的管理员账号可在「系统设置」调整运行模式                 |

## 问题反馈

- [GitHub Issues](https://github.com/qion888/ldsub2api/issues) —— 提交 Bug、功能建议与更新问题请直接新建 Issue。
- **QQ 交流群**：**964974938** —— 日常使用交流、快速提问。
- 反馈时建议附上当前版本、操作系统、复现步骤和 `.runtime/logs/` 中的相关日志；**请不要粘贴真实账号密码、2FA 密钥、订单数据或数据库文件**。

## 支持本项目

如果 TIDEMARK 对你有帮助，欢迎在 [GitHub 仓库](https://github.com/qion888/ldsub2api) 点个 **Star** 支持一下，也欢迎把使用体验分享给朋友或提交 [Issue](https://github.com/qion888/ldsub2api/issues)。

## 许可证

[Apache License 2.0](LICENSE)
