# Read Windows system proxy (WinINET) and print host:port. Prints nothing if disabled.
# Called by start.bat to feed Node's native fetch the same exit as the browser.
$p = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
if ($p -and $p.ProxyEnable -eq 1 -and $p.ProxyServer) {
  $s = [string]$p.ProxyServer
  # e.g. "http=host:port;https=host:port" -> prefer https value
  if ($s -match 'https=([^;]+)') {
    $s = $Matches[1]
  } elseif ($s -match 'http=([^;]+)') {
    $s = $Matches[1]
  }
  Write-Output $s.Trim()
}
