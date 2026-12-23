param([Parameter(Mandatory=$true)][string]$Url, [Parameter(Mandatory=$true)][string]$Tag, [Parameter(Mandatory=$true)][string]$Out, [int]$BudgetMs = 30000, [int]$TimeoutSec = 240)
$ErrorActionPreference = 'Stop'
$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
if (-not (Test-Path $chrome)) { throw 'no browser found' }
$work = Join-Path $env:TEMP ('dsh-probe-' + $Tag + '-' + (Get-Random))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$udd = Join-Path $work 'profile'
$errF = Join-Path $work 'stderr.txt'
$outF = Join-Path $work 'stdout.txt'
$fHeadless = '--headless=new'
$fNoGpu = '--disable-gpu'
$fSwift = '--enable-unsafe-swiftshader'
$fNoFirst = '--no-first-run'
$fNoBrowser = '--no-default-browser-check'
$fHide = '--hide-scrollbars'
$fMute = '--mute-audio'
$fLog = '--enable-logging=stderr'
$fUdd = '--user-data-dir=' + $udd
$fSize = '--window-size=1600,900'
$fBudget = '--virtual-time-budget=' + $BudgetMs
$flags = @($fHeadless, $fNoGpu, $fSwift, $fNoFirst, $fNoBrowser, $fHide, $fMute, $fLog, $fUdd, $fSize, $fBudget)
$flags += $Url
$pos = @($flags | Where-Object { $_ -notmatch '^--' })
if ($pos.Count -ne 1) { throw ('mangled args: ' + $pos.Count + ' positional') }
$p = Start-Process -FilePath $chrome -ArgumentList $flags -PassThru -RedirectStandardError $errF -RedirectStandardOutput $outF
$deadline = (Get-Date).AddSeconds($TimeoutSec)
while (-not $p.HasExited -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
if (-not $p.HasExited) {
  Get-CimInstance Win32_Process -Filter ('ParentProcessId=' + $p.Id) -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
  throw 'chrome hung - killed tree'
}
$err = ''
if (Test-Path $errF) { $err = Get-Content $errF -Raw }
# 'PROBE ' (with trailing space) cannot collide with the echoed URL 'probe.html'
$keep = @($err -split "`n" | Where-Object { $_ -match 'PROBE |Uncaught|SyntaxError|Startup error|Multiple targets|FATAL' })
Set-Content -Path $Out -Value ($keep -join "`n") -Encoding utf8
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
# AUDIT FIX (2026-12-20, N18): fail loudly when the suite did not actually run or
# any scenario failed — an empty/garbage capture must not exit 0 (that is how a
# broken harness masks itself).
$all = if (Test-Path $Out) { Get-Content $Out -Raw } else { '' }
if ($all -notmatch 'PROBE SUMMARY') { throw 'PROBE produced no SUMMARY line - harness or page failure (see output above)' }
if ($all -cmatch '\bFAIL\b') { throw 'PROBE reported FAIL scenarios - see ' + $Out }   # case-sensitive: 'fail=0' in the summary must not trip this