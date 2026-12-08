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
# Identity is never "the PID alone": the creation time recorded when the process
# was started must still match, so a recycled PID is refused. The executable path
# is checked too, and a record that does not carry both facts is never killed —
# it is only forgotten. This mirrors `stopVerified` in `chat/instances.js`, which
# is the single verified-stop policy for the extension's own kill paths.
param(
  [Parameter(Mandatory = $true)][string]$RecordFile,
  [int]$WaitSeconds = 20
)

$ErrorActionPreference = 'SilentlyContinue'
Start-Sleep -Seconds $WaitSeconds

if (-not (Test-Path -LiteralPath $RecordFile)) { exit 0 }

try {
  $record = Get-Content -LiteralPath $RecordFile -Raw | ConvertFrom-Json
} catch {
  exit 0
}

# The instance was adopted by a reloaded extension host; leave it alone.
if ($record.state -ne 'dormant') { exit 0 }

# A heartbeat younger than the grace period means another owner is live.
$heartbeat = [datetime]::MinValue
if ($record.heartbeatAt) {
  try { $heartbeat = [datetime]::Parse($record.heartbeatAt, [Globalization.CultureInfo]::InvariantCulture).ToUniversalTime() } catch { }
}
$age = ((Get-Date).ToUniversalTime() - $heartbeat).TotalSeconds
if ($age -lt ($WaitSeconds - 2)) { exit 0 }

# Verify the process identity before stopping anything.
$process = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $record.pid) | Select-Object -First 1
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

taskkill /PID $record.pid /T /F | Out-Null
Remove-Item -LiteralPath $RecordFile -Force
exit 0
