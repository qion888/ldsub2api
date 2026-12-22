[CmdletBinding()]
param(
    [switch]$AutoInstall,
    [switch]$SkipInstall,
    [switch]$BootstrapOnly,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$backendDirectory = Join-Path $PSScriptRoot 'backend'
$frontendDirectory = Join-Path $PSScriptRoot 'frontend'
$nodeModules = Join-Path $frontendDirectory 'node_modules'
$viteCommand = Join-Path $nodeModules '.bin\vite.cmd'
$requirements = Join-Path $backendDirectory 'requirements.txt'
$runtimeDirectory = Join-Path $PSScriptRoot '.runtime'
$logDirectory = Join-Path $runtimeDirectory 'logs'
$backendPidFile = Join-Path $runtimeDirectory 'backend.pid'
$loginEngineDirectory = Join-Path $PSScriptRoot 'login-engine'
$loginEnginePidFile = Join-Path $runtimeDirectory 'login-engine.pid'
$loginEnginePort = if ($env:TIDEMARK_LOGIN_ENGINE_PORT) { [int]$env:TIDEMARK_LOGIN_ENGINE_PORT } else { 8790 }
$packageLock = Join-Path $frontendDirectory 'package-lock.json'

if ($AutoInstall -and $SkipInstall) {
    throw '-AutoInstall and -SkipInstall cannot be used together.'
}

function Write-LdxpStep([string]$Message) {
    Write-Host "`n==> $Message" -ForegroundColor Cyan
}

# Read the Windows system proxy (WinINET) so the login engine's native Node fetch
# uses the same exit as the browser. Prints nothing when the system proxy is off;
# in that case the existing TUN / environment settings are left untouched.
function Get-LdxpSystemProxyAddress {
    try {
        $settings = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
        if (-not $settings -or $settings.ProxyEnable -ne 1 -or -not $settings.ProxyServer) { return '' }
        $server = [string]$settings.ProxyServer
        if ($server -match 'https=([^;]+)') { $server = $Matches[1] }
        elseif ($server -match 'http=([^;]+)') { $server = $Matches[1] }
        return $server.Trim()
    } catch { return '' }
}

function Update-LdxpPath {
    $paths = @(
        $env:Path,
        [Environment]::GetEnvironmentVariable('Path', 'User'),
        [Environment]::GetEnvironmentVariable('Path', 'Machine')
    ) -join ';'
    $seen = @{}
    $env:Path = (($paths -split ';') | Where-Object {
        $value = [string]$_
        if ([string]::IsNullOrWhiteSpace($value)) { return $false }
        $key = $value.Trim().TrimEnd('\').ToLowerInvariant()
        if ($seen.ContainsKey($key)) { return $false }
        $seen[$key] = $true
        return $true
    }) -join ';'
}

function Confirm-LdxpInstall([string]$DisplayName) {
    if ($SkipInstall) { return $false }
    if ($AutoInstall -or $env:TIDEMARK_AUTO_INSTALL -eq '1') { return $true }
    if ($env:TIDEMARK_AUTO_INSTALL -eq '0') { return $false }
    if ([Console]::IsInputRedirected) {
        throw "Missing $DisplayName. Run .\start.ps1 -AutoInstall to install it automatically."
    }
    Write-Host ''
    Write-Host "未检测到可用的 $DisplayName。" -ForegroundColor Yellow
    $answer = Read-Host '是否使用 Windows 程序包管理器自动安装？[Y/n]'
    return [string]::IsNullOrWhiteSpace($answer) -or $answer.Trim() -match '^(?i:y|yes|是)$'
}

function Install-LdxpRuntime(
    [string]$DisplayName,
    [string]$PackageId,
    [string]$ManualUrl
) {
    if (-not (Confirm-LdxpInstall $DisplayName)) {
        throw "缺少 $DisplayName。请安装后重新运行脚本：$ManualUrl"
    }
    $winget = Get-Command 'winget.exe' -ErrorAction SilentlyContinue
    if (-not $winget) {
        throw "未找到 winget，无法自动安装 $DisplayName。请先从 Microsoft Store 安装应用安装程序，或访问 $ManualUrl"
    }
    Write-LdxpStep "正在安装 $DisplayName"
    & $winget.Source install `
        --id $PackageId `
        --exact `
        --source winget `
        --scope user `
        --silent `
        --accept-package-agreements `
        --accept-source-agreements `
        --disable-interactivity
    if ($LASTEXITCODE -ne 0) {
        throw "$DisplayName 自动安装失败（winget 退出码 $LASTEXITCODE）。请访问 $ManualUrl 手动安装后重试。"
    }
    Update-LdxpPath
}

function Test-LdxpPythonVersion([string]$Executable) {
    if ([string]::IsNullOrWhiteSpace($Executable)) { return $false }
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $Executable -c "import sys; raise SystemExit(0 if (3, 10) <= sys.version_info[:2] else 1)" *> $null
        return $LASTEXITCODE -eq 0
    }
    catch { return $false }
    finally { $ErrorActionPreference = $previousPreference }
}

function Get-LdxpPythonVersion([string]$Executable) {
    if ([string]::IsNullOrWhiteSpace($Executable)) { return '' }
    try {
        $raw = [string](& $Executable -c 'import sys; print("%d.%d.%d" % sys.version_info[:3])' 2>$null)
        if ($raw -match '^\d+\.\d+\.\d+') { return $Matches[0] }
    }
    catch { return '' }
    return ''
}

function Resolve-LdxpPython {
    $script:LdxpLowPython = ''
    $candidates = @()
    if (-not [string]::IsNullOrWhiteSpace($env:TIDEMARK_PYTHON)) {
        $candidates += $env:TIDEMARK_PYTHON
    }
    $candidates += @(
        (Join-Path $runtimeDirectory 'python\Scripts\python.exe'),
        (Join-Path $runtimeDirectory 'python\python.exe'),
        (Join-Path $runtimeDirectory 'python.exe')
    )
    if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        $candidates += Get-ChildItem `
            -Path (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python*\python.exe') `
            -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName
    }
    $launcher = Get-Command 'py' -ErrorAction SilentlyContinue
    if ($launcher) {
        & $launcher.Source -0p 2>$null | ForEach-Object {
            if ([string]$_ -match '([A-Za-z]:\\.*\\python(?:[0-9.]*)?\.exe)\s*$') {
                $candidates += $Matches[1]
            }
        }
    }
    $candidates += 'python'
    $seen = @{}
    foreach ($candidate in $candidates) {
        if ([string]::IsNullOrWhiteSpace([string]$candidate)) { continue }
        $candidateKey = ([string]$candidate).ToLowerInvariant()
        if ($seen.ContainsKey($candidateKey)) { continue }
        $seen[$candidateKey] = $true
        $resolved = $null
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $resolved = (Resolve-Path -LiteralPath $candidate).Path
        }
        else {
            $command = Get-Command $candidate -ErrorAction SilentlyContinue
            if ($command) {
                $resolved = $command.Source
            }
        }
        if ($resolved) {
            if (Test-LdxpPythonVersion $resolved) {
                return $resolved
            }
            if (-not $script:LdxpLowPython) {
                $foundVersion = Get-LdxpPythonVersion $resolved
                if ($foundVersion) { $script:LdxpLowPython = "$foundVersion ($resolved)" }
            }
        }
    }
    return $null
}

function Ensure-LdxpPython {
    $pythonExecutable = Resolve-LdxpPython
    if ($pythonExecutable) { return $pythonExecutable }
    if ($script:LdxpLowPython) {
        Write-Warning "检测到 Python $($script:LdxpLowPython)，低于要求的最低版本 3.10；将尝试安装兼容版本。"
    }
    Install-LdxpRuntime `
        -DisplayName 'Python 3.12' `
        -PackageId 'Python.Python.3.12' `
        -ManualUrl 'https://www.python.org/downloads/windows/'
    $pythonExecutable = Resolve-LdxpPython
    if (-not $pythonExecutable) {
        throw 'Python 安装完成，但当前窗口仍未找到 Python 3.10+。请关闭此窗口后重新运行 start.ps1。'
    }
    return $pythonExecutable
}

function Test-LdxpNodeVersion([string]$Executable) {
    if ([string]::IsNullOrWhiteSpace($Executable)) { return $false }
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $rawVersion = [string](& $Executable --version 2>$null)
    }
    catch { return $false }
    finally { $ErrorActionPreference = $previousPreference }
    if ($LASTEXITCODE -ne 0 -or $rawVersion -notmatch '^v(\d+)\.(\d+)\.') { return $false }
    $major = [int]$Matches[1]
    $minor = [int]$Matches[2]
    return ($major -eq 20 -and $minor -ge 19) -or ($major -ge 22)
}

function Resolve-LdxpNodeRuntime {
    $script:LdxpLowNode = ''
    $nodeCandidates = @()
    $nodeCommand = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if ($nodeCommand) { $nodeCandidates += $nodeCommand.Source }
    if ($env:ProgramFiles) { $nodeCandidates += Join-Path $env:ProgramFiles 'nodejs\node.exe' }
    if (${env:ProgramFiles(x86)}) { $nodeCandidates += Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe' }
    if ($env:LOCALAPPDATA) { $nodeCandidates += Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe' }
    $nodeExecutable = $null
    foreach ($candidate in $nodeCandidates) {
        if (-not $candidate -or -not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        if (Test-LdxpNodeVersion $candidate) { $nodeExecutable = $candidate; break }
        if (-not $script:LdxpLowNode) {
            $rawVersion = [string](& $candidate --version 2>$null)
            if ($rawVersion -match '^v\d+\.\d+\.\d+') { $script:LdxpLowNode = "$($Matches[0]) ($candidate)" }
        }
    }
    if (-not $nodeExecutable) { return $null }

    $npmCandidates = @(
        (Join-Path (Split-Path -Parent $nodeExecutable) 'npm.cmd'),
        (Join-Path (Split-Path -Parent $nodeExecutable) 'npm.ps1')
    )
    $npmCommand = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
    if ($npmCommand) { $npmCandidates += $npmCommand.Source }
    $npmCommand = Get-Command 'npm' -ErrorAction SilentlyContinue
    if ($npmCommand) { $npmCandidates += $npmCommand.Source }
    $npmExecutable = $npmCandidates | Where-Object {
        $_ -and (Test-Path -LiteralPath $_ -PathType Leaf)
    } | Select-Object -First 1
    if (-not $npmExecutable) { return $null }
    return @{ Node = $nodeExecutable; Npm = $npmExecutable }
}

function Ensure-LdxpNodeRuntime {
    $runtime = Resolve-LdxpNodeRuntime
    if ($runtime) { return $runtime }
    if ($script:LdxpLowNode) {
        Write-Warning "检测到 Node.js $($script:LdxpLowNode)，低于要求的最低版本 20.19（或 22+）；将尝试安装兼容版本。"
    }
    Install-LdxpRuntime `
        -DisplayName 'Node.js LTS（含 npm）' `
        -PackageId 'OpenJS.NodeJS.LTS' `
        -ManualUrl 'https://nodejs.org/en/download'
    $runtime = Resolve-LdxpNodeRuntime
    if (-not $runtime) {
        throw 'Node.js 安装完成，但当前窗口仍未找到兼容的 Node.js/npm。请关闭此窗口后重新运行 start.ps1。'
    }
    return $runtime
}

function Test-LdxpBackendDependencies([string]$PythonExecutable) {
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $PythonExecutable -c "import selenium, ddddocr, numpy, onnxruntime" *> $null
        return $LASTEXITCODE -eq 0
    }
    catch { return $false }
    finally { $ErrorActionPreference = $previousPreference }
}

function Ensure-LdxpPip([string]$PythonExecutable) {
    $pipReady = $false
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $PythonExecutable -m pip --version *> $null
        $pipReady = $LASTEXITCODE -eq 0
    }
    catch { $pipReady = $false }
    finally { $ErrorActionPreference = $previousPreference }
    if ($pipReady) { return }
    if ($SkipInstall) {
        throw '当前 Python 没有 pip。请安装带 pip 的 Python，或去掉 -SkipInstall 让脚本自动修复。'
    }
    Write-LdxpStep '正在为 Python 安装 pip'
    & $PythonExecutable -m ensurepip --upgrade
    if ($LASTEXITCODE -ne 0) {
        throw 'pip 安装失败，请修复 Python 安装后重试。'
    }
}

function Ensure-LdxpFrontendDependencies([string]$NpmExecutable) {
    if (Test-Path -LiteralPath $viteCommand -PathType Leaf) { return }
    $installCommand = if (Test-Path -LiteralPath $packageLock -PathType Leaf) { 'ci' } else { 'install' }
    if ($SkipInstall) {
        throw "缺少前端依赖。请运行：npm --prefix `"$frontendDirectory`" $installCommand"
    }
    Write-LdxpStep '正在安装前端依赖（首次运行可能需要几分钟）'
    & $NpmExecutable --prefix $frontendDirectory $installCommand
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $viteCommand -PathType Leaf)) {
        throw "前端依赖安装失败。请检查网络后运行：npm --prefix `"$frontendDirectory`" $installCommand"
    }
}

function Stop-RecordedLdxpBackend {
    if (-not (Test-Path -LiteralPath $backendPidFile)) { return }
    $recordedPid = 0
    $recordedValue = [string](Get-Content -LiteralPath $backendPidFile -Raw)
    if ([int]::TryParse($recordedValue.Trim(), [ref]$recordedPid)) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $recordedPid" -ErrorAction SilentlyContinue
        $backendScript = (Join-Path $PSScriptRoot 'backend\main.py').ToLowerInvariant()
        if ($process -and ([string]$process.CommandLine).ToLowerInvariant().Contains($backendScript)) {
            Stop-Process -Id $recordedPid -Force -ErrorAction SilentlyContinue
        }
    }
    Remove-Item -LiteralPath $backendPidFile -Force -ErrorAction SilentlyContinue
}

function Get-FreeLocalPort([int]$StartPort) {
    foreach ($port in $StartPort..($StartPort + 50)) {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
        try {
            $listener.Start()
            return $port
        }
        catch {
            continue
        }
        finally {
            $listener.Stop()
        }
    }
    throw "No available local port found after $StartPort"
}

function Wait-LdxpBackend([int]$Port, $Process) {
    foreach ($attempt in 1..50) {
        if ($Process.HasExited) {
            throw "Backend exited before becoming ready (exit code $($Process.ExitCode))"
        }
        try {
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
            $authStatus = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/auth/status" -TimeoutSec 2
            $authMe = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/auth/me" -TimeoutSec 2
            if (
                $health.ok `
                -and $health.sub2api_accounts `
                -and $health.sub2api_card_import_history_delete `
                -and $health.order_complaint_submit `
                -and $health.order_complaint_history `
                -and $authStatus.ok `
                -and ($authStatus.PSObject.Properties.Name -contains 'needs_setup') `
                -and $authMe.ok `
                -and ($authMe.PSObject.Properties.Name -contains 'authenticated')
            ) {
                return
            }
        }
        catch {}
        Start-Sleep -Milliseconds 200
    }
    throw 'Backend readiness check failed: required auth, Sub2API, or order complaint routes were not loaded'
}

function Wait-LdxpFrontend([int]$Port, $Process) {
    foreach ($attempt in 1..60) {
        if ($Process.HasExited) {
            throw "Frontend exited before becoming ready (exit code $($Process.ExitCode))"
        }
        $client = [System.Net.Sockets.TcpClient]::new()
        try {
            $connect = $client.ConnectAsync('127.0.0.1', $Port)
            if ($connect.Wait(500) -and $client.Connected) {
                return
            }
        }
        catch {}
        finally {
            $client.Dispose()
        }
        Start-Sleep -Milliseconds 200
    }
    throw 'Frontend readiness check failed; inspect .runtime\logs\frontend.log'
}

function Open-LdxpBrowser([string]$Url) {
    if ($NoBrowser -or $env:TIDEMARK_OPEN_BROWSER -eq '0') { return }
    try {
        Start-Process -FilePath $Url | Out-Null
        Write-Host "Browser:       default browser open requested" -ForegroundColor DarkGray
    }
    catch {
        Write-Warning "无法打开默认浏览器，请手动访问：$Url"
    }
}

New-Item -ItemType Directory -Path $runtimeDirectory, $logDirectory -Force | Out-Null
$pythonExecutable = Ensure-LdxpPython
$nodeRuntime = Ensure-LdxpNodeRuntime
$npmExecutable = $nodeRuntime.Npm
Ensure-LdxpFrontendDependencies $npmExecutable
Stop-RecordedLdxpBackend

if (Test-Path $requirements) {
    $backendDependenciesReady = Test-LdxpBackendDependencies $pythonExecutable
    if (-not $backendDependenciesReady) {
        if ($SkipInstall) {
            Write-Warning '缺少可选的 OCR 依赖；已按 -SkipInstall 跳过安装，订单查询将使用手动验证码。'
        }
        else {
            $runtimeEnvironment = Join-Path $runtimeDirectory 'python'
            $runtimePython = Join-Path $runtimeEnvironment 'Scripts\python.exe'
            $selectedPython = [IO.Path]::GetFullPath($pythonExecutable)
            $runtimePythonPath = [IO.Path]::GetFullPath($runtimePython)
            if (-not $selectedPython.Equals($runtimePythonPath, [StringComparison]::OrdinalIgnoreCase)) {
                Write-LdxpStep '正在创建项目专用的 Python 环境'
                & $pythonExecutable -m venv $runtimeEnvironment
                if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $runtimePython -PathType Leaf)) {
                    throw '项目专用 Python 环境创建失败。请修复 Python 安装后重试。'
                }
                $pythonExecutable = $runtimePython
            }
            Ensure-LdxpPip $pythonExecutable
            Write-LdxpStep '正在安装后端浏览器验证和 OCR 依赖'
            & $pythonExecutable -m pip install -r $requirements
            $backendDependenciesReady = $LASTEXITCODE -eq 0 -and (Test-LdxpBackendDependencies $pythonExecutable)
        }
        if (-not $backendDependenciesReady) {
            Write-Warning '部分 OCR 依赖安装失败，订单查询仍可使用手动验证码。需要完整功能时，请检查网络后重新运行 start.ps1。'
        }
    }
}

Write-Host "Python: $pythonExecutable" -ForegroundColor DarkGray
Write-Host "Node.js: $($nodeRuntime.Node)" -ForegroundColor DarkGray
Write-Host "npm: $npmExecutable" -ForegroundColor DarkGray
if ($BootstrapOnly) {
    Write-Host '依赖检查完成，可以运行 .\start.ps1 启动服务。' -ForegroundColor Green
    return
}

$backendPort = Get-FreeLocalPort 8000
$frontendPort = Get-FreeLocalPort 5173
$env:TIDEMARK_PORT = [string]$backendPort
$env:TIDEMARK_FRONTEND_URL = "http://127.0.0.1:$frontendPort/"

# 登录引擎（Node + Playwright 登录状态机），端口 8790。
$loginEngineProcess = $null
$loginEngineScript = Join-Path $loginEngineDirectory 'server.js'
if (Test-Path -LiteralPath $loginEngineScript) {
    $env:TIDEMARK_LOGIN_ENGINE_URL = "http://127.0.0.1:$loginEnginePort"
    $loginEngineLog = Join-Path $logDirectory 'login-engine.log'
    $loginEngineErrorLog = Join-Path $logDirectory 'login-engine.error.log'
    $loginEngineArgs = 'server.js'
    # Windows PowerShell 5.1 的 Start-Process 没有 -Environment，改用进程级环境变量继承。
    $prevPort = $env:PORT
    $prevNoAuto = $env:NOAUTO
    $prevHttpProxy = $env:HTTP_PROXY
    $prevHttpsProxy = $env:HTTPS_PROXY
    $prevUseEnvProxy = $env:NODE_USE_ENV_PROXY
    $prevNoProxy = $env:NO_PROXY
    $prevNoProxyLower = $env:no_proxy
    $env:PORT = [string]$loginEnginePort
    $env:NOAUTO = '1'
    # Node 22 native fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1.
    # Read the system proxy so token exchange uses the same exit as the browser.
    # Do not overwrite an explicit NO_PROXY: the engine appends Sub2API hosts itself.
    $systemProxy = Get-LdxpSystemProxyAddress
    if ($systemProxy) {
        $env:HTTP_PROXY = "http://$systemProxy"
        $env:HTTPS_PROXY = "http://$systemProxy"
        $env:NODE_USE_ENV_PROXY = '1'
        # Keep loopback out of the proxy even when the host had no NO_PROXY set.
        $currentNoProxy = if ($env:NO_PROXY) { $env:NO_PROXY } elseif ($env:no_proxy) { $env:no_proxy } else { '' }
        $noProxyHosts = @('127.0.0.1', 'localhost', '::1')
        foreach ($hostName in $noProxyHosts) {
            if ($currentNoProxy -notmatch "(^|,)\s*$([regex]::Escape($hostName))\s*(,|$)") {
                $currentNoProxy = if ($currentNoProxy) { "$currentNoProxy,$hostName" } else { $hostName }
            }
        }
        $env:NO_PROXY = $currentNoProxy
        $env:no_proxy = $currentNoProxy
        Write-Host "Login engine uses system proxy $systemProxy for outbound fetch." -ForegroundColor Yellow
    }
    try {
        $loginEngineProcess = Start-Process $nodeRuntime.Node `
            -ArgumentList $loginEngineArgs `
            -WorkingDirectory $loginEngineDirectory `
            -WindowStyle Hidden `
            -RedirectStandardOutput $loginEngineLog `
            -RedirectStandardError $loginEngineErrorLog `
            -PassThru
    } finally {
        $env:PORT = $prevPort
        $env:NOAUTO = $prevNoAuto
        $env:HTTP_PROXY = $prevHttpProxy
        $env:HTTPS_PROXY = $prevHttpsProxy
        $env:NODE_USE_ENV_PROXY = $prevUseEnvProxy
        $env:NO_PROXY = $prevNoProxy
        $env:no_proxy = $prevNoProxyLower
    }
    Set-Content -LiteralPath $loginEnginePidFile -Value $loginEngineProcess.Id -NoNewline
    Write-Host "Starting login engine at http://127.0.0.1:$loginEnginePort"
} else {
    Write-Host "Login engine not found at $loginEngineScript; login features will be unavailable." -ForegroundColor Yellow
}

$backendScript = Join-Path $backendDirectory 'main.py'
$frontendLog = Join-Path $logDirectory 'frontend.log'
$frontendErrorLog = Join-Path $logDirectory 'frontend.error.log'
$frontendArguments = "--prefix `"$frontendDirectory`" run dev -- --host 127.0.0.1 --port $frontendPort --strictPort"
$restartRequestFile = Join-Path $runtimeDirectory 'restart-request'
# 本地回环地址永不走代理：即使终端继承了梯子的 HTTP_PROXY，也不影响本机 Sub2API 读写。
$prevBackendNoProxy = $env:NO_PROXY
$curBackendNoProxy = if ($env:NO_PROXY) { $env:NO_PROXY } elseif ($env:no_proxy) { $env:no_proxy } else { '' }
foreach ($hostName in @('127.0.0.1','localhost','::1')) {
    if ($curBackendNoProxy -notmatch "(^|,)\s*$([regex]::Escape($hostName))\s*(,|$)") {
        $curBackendNoProxy = if ($curBackendNoProxy) { "$curBackendNoProxy,$hostName" } else { $hostName }
    }
}
$backendProcess = $null
$frontendProcess = $null
$restartCycle = 0

try {
    while ($true) {
        $restartCycle++
        Write-Host "Starting backend at http://127.0.0.1:$backendPort"
        $env:NO_PROXY = $curBackendNoProxy
        $env:no_proxy = $curBackendNoProxy
        $backendProcess = Start-Process $pythonExecutable `
            -ArgumentList ('"{0}"' -f $backendScript) `
            -WorkingDirectory $backendDirectory `
            -WindowStyle Hidden `
            -PassThru
        $env:NO_PROXY = $prevBackendNoProxy
        Set-Content -LiteralPath $backendPidFile -Value $backendProcess.Id -NoNewline
        Wait-LdxpBackend $backendPort $backendProcess
        $env:TIDEMARK_API_TARGET = "http://127.0.0.1:$backendPort"
        $frontendProcess = Start-Process $npmExecutable `
            -ArgumentList $frontendArguments `
            -WorkingDirectory $frontendDirectory `
            -WindowStyle Hidden `
            -RedirectStandardOutput $frontendLog `
            -RedirectStandardError $frontendErrorLog `
            -PassThru
        Wait-LdxpFrontend $frontendPort $frontendProcess
        if ($restartCycle -eq 1) {
            Open-LdxpBrowser "http://127.0.0.1:$frontendPort/"
            Write-Host ''
            Write-Host '========================================' -ForegroundColor DarkGray
            Write-Host 'TIDEMARK services started' -ForegroundColor Green
            Write-Host "Frontend:      http://127.0.0.1:$frontendPort" -ForegroundColor Cyan
            Write-Host "Backend API:   http://127.0.0.1:$backendPort" -ForegroundColor Cyan
            Write-Host "Health check:  http://127.0.0.1:$backendPort/api/health" -ForegroundColor Cyan
            Write-Host "Account list:  http://127.0.0.1:$backendPort/api/sub2api/accounts" -ForegroundColor Cyan
            if ($loginEngineProcess) {
                Write-Host "Login engine:  http://127.0.0.1:$loginEnginePort" -ForegroundColor Cyan
            }
            Write-Host "Ports:         frontend=$frontendPort  backend=$backendPort  login-engine=$loginEnginePort" -ForegroundColor Yellow
            if ($NoBrowser -or $env:TIDEMARK_OPEN_BROWSER -eq '0') {
                Write-Host 'Browser:       disabled' -ForegroundColor DarkGray
            }
            Write-Host 'Press Ctrl+C to stop all services.' -ForegroundColor DarkGray
            Write-Host '========================================' -ForegroundColor DarkGray
        } else {
            Write-Host 'TIDEMARK services restarted' -ForegroundColor Green
            Write-Host "Frontend:      http://127.0.0.1:$frontendPort" -ForegroundColor Cyan
            Write-Host "Backend API:   http://127.0.0.1:$backendPort" -ForegroundColor Cyan
        }

        # 仅在收到 /api/version/restart 的重启标记时自动拉起；异常退出不做无限重启。
        while (-not $frontendProcess.HasExited -and -not $backendProcess.HasExited -and -not (Test-Path -LiteralPath $restartRequestFile)) {
            Start-Sleep -Milliseconds 400
        }
        $restartRequested = Test-Path -LiteralPath $restartRequestFile
        if ($restartRequested -and $backendProcess -and -not $backendProcess.HasExited) {
            # 后端提交重启请求后会自行退出，先等它释放监听端口。
            $backendProcess.WaitForExit(5000) | Out-Null
        }
        Remove-Item -LiteralPath $restartRequestFile -Force -ErrorAction SilentlyContinue
        if ($frontendProcess -and -not $frontendProcess.HasExited) {
            Stop-Process -Id $frontendProcess.Id -Force -ErrorAction SilentlyContinue
        }
        if ($backendProcess -and -not $backendProcess.HasExited) {
            Stop-Process -Id $backendProcess.Id -Force -ErrorAction SilentlyContinue
        }
        $frontendProcess = $null
        $backendProcess = $null
        if (-not $restartRequested) {
            throw '服务进程已退出（并非重启请求），已停止全部服务。'
        }
        # npm 启动的 Vite 子进程不会随 npm 退出，按监听端口清理残留后再重拉。
        foreach ($port in @($backendPort, $frontendPort)) {
            $owners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
            foreach ($owner in $owners) {
                if ($owner -and $owner -ne $PID) {
                    Stop-Process -Id $owner -Force -ErrorAction SilentlyContinue
                }
            }
        }
        $portDeadline = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $portDeadline) {
            $listeners = @(Get-NetTCPConnection -LocalPort $backendPort, $frontendPort -State Listen -ErrorAction SilentlyContinue)
            if (-not $listeners) { break }
            Start-Sleep -Milliseconds 300
        }
    }
}
finally {
    if ($frontendProcess -and -not $frontendProcess.HasExited) {
        Stop-Process -Id $frontendProcess.Id -Force -ErrorAction SilentlyContinue
    }
    if ($backendProcess -and -not $backendProcess.HasExited) {
        Stop-Process -Id $backendProcess.Id -Force -ErrorAction SilentlyContinue
    }
    if ($loginEngineProcess -and -not $loginEngineProcess.HasExited) {
        Stop-Process -Id $loginEngineProcess.Id -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $backendPidFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $loginEnginePidFile -Force -ErrorAction SilentlyContinue
}
