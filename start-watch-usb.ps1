<#
.SYNOPSIS
    Starts W.A.T.C.H. v2.0 Next.js web backend and Python COM4 USB Serial Bridge.
.DESCRIPTION
    Checks COM4 serial port availability, loads environment variables from
    apps/web/.env.local if not already set (without printing secret values),
    prevents duplicate Next.js / bridge processes, and launches both cleanly.
#>

param(
    [string]$ComPort = $(if ($env:WATCH_USB_PORT) { $env:WATCH_USB_PORT } elseif ($env:COM_PORT) { $env:COM_PORT } else { "COM4" }),
    [int]$BaudRate = $(if ($env:BAUD_RATE) { [int]$env:BAUD_RATE } else { 115200 }),
    [string]$BackendUrl = $(if ($env:BACKEND_URL) { $env:BACKEND_URL } else { "http://127.0.0.1:3000" }),
    [string]$DeviceId = $(if ($env:DEVICE_ID) { $env:DEVICE_ID } else { "WATCH-CAM-001" }),
    [switch]$NoAutoDiscover
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$EnvFile = Join-Path $RepoRoot "apps\web\.env.local"
$BridgeScript = Join-Path $RepoRoot "tools\usb_bridge\bridge.py"

Write-Host "========================================================" -ForegroundColor Green
Write-Host "   W.A.T.C.H. v2.0 - USB Direct Serial Startup" -ForegroundColor Green
Write-Host "========================================================" -ForegroundColor Green

# 1. Load .env.local if API_DEVICE_TOKEN is not already set in environment
if (-not $env:API_DEVICE_TOKEN -and (Test-Path $EnvFile)) {
    Get-Content $EnvFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line -match "^([A-Za-z_][A-Za-z0-9_]*)=(.*)$") {
            $key = $matches[1]
            $val = $matches[2].Trim().Trim('"').Trim("'")
            if (-not [Environment]::GetEnvironmentVariable($key, "Process")) {
                [Environment]::SetEnvironmentVariable($key, $val, "Process")
            }
        }
    }
}

if (-not $env:API_DEVICE_TOKEN) {
    Write-Host "[ERROR] API_DEVICE_TOKEN is not set in environment or apps\web\.env.local." -ForegroundColor Red
    Write-Host "        Configure API_DEVICE_TOKEN before starting the USB bridge." -ForegroundColor Yellow
    exit 1
}

if (-not $env:SESSION_SECRET) {
    Write-Host "[WARN] SESSION_SECRET is not set; Next.js auth routes require SESSION_SECRET in production." -ForegroundColor Yellow
}

# 2. Check Python & bridge dependencies
if (-not (Get-Command py -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Python launcher 'py' not found on PATH." -ForegroundColor Red
    exit 1
}

# 3. Check COM port availability & auto-detect CH340 (VID_1A86&PID_7523)
$AvailablePorts = [System.IO.Ports.SerialPort]::GetPortNames()
Write-Host "[Check] Detected serial ports: $(if ($AvailablePorts.Count -gt 0) { $AvailablePorts -join ', ' } else { 'None' })"

$DetectedCh340Port = $null
if (-not $NoAutoDiscover) {
    try {
        $Ch340PnP = Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue |
            Where-Object { $_.PNPDeviceID -match "VID_1A86" -and $_.PNPDeviceID -match "PID_7523" -and $_.Name -match "\((COM\d+)\)" } |
            Select-Object -First 1
        if ($Ch340PnP -and $Ch340PnP.Name -match "\((COM\d+)\)") {
            $DetectedCh340Port = $matches[1].ToUpperInvariant()
            Write-Host "[OK] Auto-detected CH340 USB-to-Serial adapter on $DetectedCh340Port ($($Ch340PnP.Name))." -ForegroundColor Green
        }
    } catch {
        Write-Host "[WARN] WMI PnP CH340 check skipped: $($_.Exception.Message)" -ForegroundColor Yellow
    }

    if (-not $DetectedCh340Port) {
        try {
            $PyCh340 = & py -c "import re; from serial.tools import list_ports; m=[p.device for p in list_ports.comports() if ((getattr(p,'vid',None)==0x1A86 and getattr(p,'pid',None)==0x7523) or (re.search(r'1A86',str(getattr(p,'hwid','')),re.I) and re.search(r'7523',str(getattr(p,'hwid','')),re.I)))]; print(m[0] if m else '')" 2>$null
            if ($PyCh340 -and $PyCh340.Trim() -match "^COM\d+$") {
                $DetectedCh340Port = $PyCh340.Trim().ToUpperInvariant()
                Write-Host "[OK] pyserial detected CH340 adapter on $DetectedCh340Port." -ForegroundColor Green
            }
        } catch {
            # Python discovery inside bridge.py will handle retries automatically
        }
    }
}

$ResolvedPort = if ($DetectedCh340Port) { $DetectedCh340Port } else { $ComPort }
if (-not $DetectedCh340Port) {
    if ($AvailablePorts -contains $ResolvedPort) {
        Write-Host "[OK] Configured port $ResolvedPort detected (no CH340 VID_1A86&PID_7523 tag matched)." -ForegroundColor Green
    } else {
        Write-Host "[WARN] No CH340 (VID 1A86:7523) or $ResolvedPort currently detected. Verify ESP32-CAM-MB is plugged in and close Arduino IDE Serial Monitor." -ForegroundColor Yellow
        Write-Host "       Starting bridge with fallback port $ResolvedPort and continuous CH340 auto-discovery." -ForegroundColor Yellow
    }
}

# 4. Avoid duplicate Next.js process on port 3000
$PortInUse = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($PortInUse) {
    Write-Host "[OK] Next.js backend already listening on port 3000; skipping duplicate server launch." -ForegroundColor Cyan
} else {
    Write-Host "[Start] Launching Next.js server on port 3000..." -ForegroundColor Cyan
    Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c npm --prefix `"$RepoRoot\apps\web`" run dev" `
        -WorkingDirectory $RepoRoot `
        -WindowStyle Normal | Out-Null

    Write-Host "[Wait] Waiting for Next.js backend health check..."
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        try {
            $resp = Invoke-WebRequest -Uri "$BackendUrl/api/health" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
            if ($resp.StatusCode -ge 200) {
                $ready = $true
                break
            }
        } catch {
            Start-Sleep -Seconds 1
        }
    }
    if (-not $ready) {
        Write-Host "[WARN] Backend did not answer /api/health within 30s; USB bridge will keep retrying." -ForegroundColor Yellow
    } else {
        Write-Host "[OK] Next.js backend is ready at $BackendUrl" -ForegroundColor Green
    }
}

# 5. Avoid duplicate bridge.py instance
$ExistingBridge = Get-CimInstance Win32_Process -Filter "Name LIKE 'python%'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*bridge.py*" }
if ($ExistingBridge) {
    Write-Host "[WARN] An existing tools/usb_bridge/bridge.py instance is already running (PID: $($ExistingBridge.ProcessId))." -ForegroundColor Yellow
    exit 0
}

# 6. Export bridge runtime config and start foreground USB bridge
$env:WATCH_USB_PORT = $ResolvedPort
$env:COM_PORT = $ResolvedPort
$env:BAUD_RATE = "$BaudRate"
$env:BACKEND_URL = $BackendUrl
$env:DEVICE_ID = $DeviceId
$env:WATCH_USB_AUTO_DISCOVER = if ($NoAutoDiscover) { "false" } else { "true" }

$BridgeArgs = @("$BridgeScript", "--port", "$ResolvedPort", "--baud", "$BaudRate", "--backend-url", "$BackendUrl", "--device-id", "$DeviceId")
if ($NoAutoDiscover) {
    $BridgeArgs += "--no-auto-discover"
}

Write-Host "[Start] Starting Python USB bridge on $ResolvedPort ($BaudRate baud, auto-discover=$(-not $NoAutoDiscover)) -> $BackendUrl..." -ForegroundColor Green
& py @BridgeArgs

