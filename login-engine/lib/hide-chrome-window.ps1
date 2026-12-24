# 常驻的「隐藏自动化 Chrome 窗口」守护（从任务栏 / Alt-Tab 里也看不到）。
# 由 Node（lib/browser.js）启动。只允许处理该父进程直接启动的指定 Chrome 进程。
# Windows 会把普通最小化窗口放到 (-32000, -32000)，不能用窗口坐标判断归属。
# 输出：READY（编译完成）/ HIDDEN n（这一轮藏了 n 个窗口）
# 父进程（Node）退出后自己结束。
param(
  [int]$ParentPid = 0,
  [int]$IntervalMs = 25,
  [switch]$Once
)
$ErrorActionPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class WinHideWatch {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int idx, int val);
  public const int GWL_EXSTYLE = -20;
  public const int WS_EX_TOOLWINDOW = 0x00000080;
  public const int WS_EX_APPWINDOW = 0x00040000;
  public static int Hide(int[] pids) {
    if (pids == null || pids.Length == 0) return 0;
    HashSet<uint> set = new HashSet<uint>();
    foreach (int p in pids) set.Add((uint)p);
    int n = 0;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (set.Contains(pid)) {
        int ex = GetWindowLong(h, GWL_EXSTYLE);
        ex = (ex | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
        SetWindowLong(h, GWL_EXSTYLE, ex);
        ShowWindow(h, 0);
        n++;
      }
      return true;
    }, IntPtr.Zero);
    return n;
  }
}
"@

Write-Output 'READY'

function Get-AutoChromePids {
  if ($ParentPid -le 0) { return }
  $list = New-Object System.Collections.Generic.List[int]
  foreach ($p in (Get-CimInstance Win32_Process -Filter "Name='chrome.exe'")) {
    if ($p.ParentProcessId -ne $ParentPid) { continue }
    if ($p.CommandLine -and ($p.CommandLine -like '*--window-position=-32000*')) { $list.Add([int]$p.ProcessId) }
  }
  return $list.ToArray()
}

if ($Once) {
  $n = [WinHideWatch]::Hide((Get-AutoChromePids))
  Write-Output ('HIDDEN ' + $n)
  exit 0
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$pids = @()
$nextCim = 0
$nextParent = 1000

while ($true) {
  $now = [int]$sw.ElapsedMilliseconds

  # 每 5 秒刷新一次进程列表。
  if ($now -ge $nextCim) {
    $nextCim = $now + 5000
    $pids = Get-AutoChromePids
  }

  $n = [WinHideWatch]::Hide($pids)
  if ($n -gt 0) { Write-Output ('HIDDEN ' + $n) }

  if ($ParentPid -gt 0 -and $now -ge $nextParent) {
    $nextParent = $now + 1000
    if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
  }

  Start-Sleep -Milliseconds $IntervalMs
}
