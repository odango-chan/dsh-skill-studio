# Stop a dormant SKILL Studio DSH instance after a grace period.
#
# Spawned detached by the SKILL Studio VS Code extension when its extension host
# shuts down. VS Code exposes no "window is closing" event, and the extension
# cannot tell a window close from an extension-host reload, so it marks the
# instance record `dormant` and starts this reaper:
#
#   - if a reloaded extension host adopts the instance first, it rewrites the
#     record to `running` (with a fresh heartbeat) and the reaper exits;
#   - if the window really closed, the record is still `dormant`, its identity is
#     re-verified below, and only then is that exact process tree stopped.
#
# Grace trade-off: the default is 120 s because the reaper must tolerate a slow
# VS Code extension-host reload (the new host has to start, restore the Chat view
# and adopt the record before the reaper may act). A 20 s grace was shorter than a
# reload under concurrent load (~55 s), so the reaper killed the instance and the
# DSH session was lost. The cost is that a real window close is cleaned up after up
# to ~2 minutes instead of 20 s; adoption inside the window still cancels the
# reaper immediately because the adopted record is no longer `dormant` and its
# heartbeat is fresh.
#
# Identity is never "the PID alone": the creation time recorded when the process
# was started must still match, so a recycled PID is refused. The executable path
# is checked too, and a record that does not carry both facts is never killed —
# it is only forgotten. This mirrors `stopVerified` in `chat/instances.js`, which
# is the single verified-stop policy for the extension's own kill paths.
param(
  [Parameter(Mandatory = $true)][string]$RecordFile,
  [int]$WaitSeconds = 120
)

$ErrorActionPreference = 'Stop'
Start-Sleep -Seconds $WaitSeconds

if (-not (Test-Path -LiteralPath $RecordFile)) { exit 0 }

try {
  $record = Get-Content -LiteralPath $RecordFile -Raw | ConvertFrom-Json
} catch {
  exit 0
}

# Only this extension's record may authorise a stop.
if ($record.owner -ne 'odango-chan.skill-studio') { exit 0 }

# Runs AFTER the sleep: a reloaded host that adopted the instance rewrote the
# state to `running`, so the reaper must exit without touching the process.
if ($record.state -ne 'dormant') { exit 0 }

# A heartbeat younger than the grace period means another owner is live.
$heartbeat = [datetime]::MinValue
if ($record.heartbeatAt) {
  try { $heartbeat = [datetime]::Parse($record.heartbeatAt, [Globalization.CultureInfo]::InvariantCulture).ToUniversalTime() } catch { }
}
$age = ((Get-Date).ToUniversalTime() - $heartbeat).TotalSeconds
if ($age -lt ($WaitSeconds - 2)) { exit 0 }

# Verify the process identity before stopping anything. A failed probe is not
# "process gone": keep the record (and the service) for the next activation.
try {
  $process = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $record.pid) -ErrorAction Stop | Select-Object -First 1
} catch {
  exit 0
}
if (-not $process) {
  Remove-Item -LiteralPath $RecordFile -Force
  exit 0
}

# A recycled PID is never killed: the recorded creation time must still match.
if (-not $record.processCreationTime) {
  Remove-Item -LiteralPath $RecordFile -Force
  exit 0
}
$creationTime = $process.CreationDate.ToUniversalTime().ToString('o')
if ($creationTime -ne $record.processCreationTime) {
  # A different process now owns this PID. Never stop it; just forget the record.
  Remove-Item -LiteralPath $RecordFile -Force
  exit 0
}

# The executable path is the second identity fact. A record without it cannot be
# proven, so it is forgotten instead of killed.
if (-not $record.executablePath -or -not $process.ExecutablePath) {
  Remove-Item -LiteralPath $RecordFile -Force
  exit 0
}
$recordPath = ([string]$record.executablePath).Replace('/', '\').ToLowerInvariant()
$processPath = ([string]$process.ExecutablePath).Replace('/', '\').ToLowerInvariant()
if ($recordPath -ne $processPath) {
  Remove-Item -LiteralPath $RecordFile -Force
  exit 0
}

# Third identity fact for a v2 record: the process command line must still embed
# this instance's unique directory (the `--patch` paths). A recycled PID with the
# same executable and (impossibly) the same creation time is already excluded; this
# check additionally refuses a different DSH instance that happens to reuse the PID.
if ($record.serviceCommandLine -and $record.instanceDirectory) {
  $commandLine = ([string]$process.CommandLine).Replace('/', '\').ToLowerInvariant()
  $instanceDirectory = ([string]$record.instanceDirectory).Replace('/', '\').ToLowerInvariant()
  if ($instanceDirectory -ne '' -and -not $commandLine.Contains($instanceDirectory)) {
    Remove-Item -LiteralPath $RecordFile -Force
    exit 0
  }
}

taskkill /PID $record.pid /T /F | Out-Null
Remove-Item -LiteralPath $RecordFile -Force
exit 0
