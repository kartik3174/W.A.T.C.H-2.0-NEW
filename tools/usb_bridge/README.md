# W.A.T.C.H. v2.0 — Python USB Serial Bridge

Direct USB serial bridge connecting the **AI-Thinker ESP32-CAM** (via the **ESP32-CAM-MB / CH340** USB-to-serial adapter on `COM4` at `115200` baud) directly to the W.A.T.C.H Next.js backend (`POST /api/usb/ingest`).

## Features

- **Automatic CH340 Port Discovery (`VID 1A86:7523`)**: Scans `serial.tools.list_ports.comports()` at startup and across reconnect cycles so Windows COM port reassignments (e.g., `COM4` -> `COM7`) are detected automatically. Falls back cleanly to the configured port (`COM4` by default) when no CH340 adapter is enumerated.
- **Zero Wi-Fi dependency in USB mode**: Receives DHT11 telemetry, HC-SR501 PIR motion events, device heartbeats, and chunked OV3660 JPEG snapshots directly over USB serial.
- **No accidental ESP32 auto-reset**: Opens serial port with `dtr=False` and `rts=False` so CH340 control lines do not reboot the ESP32-CAM-MB into download mode.
- **Integrity-checked binary protocol**: Validates `0xAA 0x55` sync header, protocol version `0x01`, payload length bounds (`<= 1024`), and `CRC16-CCITT`.
- **Reliable JPEG transfer**: Reassembles indexed `CAMERA_FRAME` binary chunks, checks per-chunk CRC16 and full-image CRC16, validates JPEG SOI magic bytes (`FF D8 FF`), and sends `ACK` frames back to the ESP32.
- **Authenticated ingestion**: Sends `X-Device-Token` from environment variables (never hardcoded) to `POST /api/usb/ingest` and relays queued dashboard commands (`CAPTURE_SNAPSHOT`, `BUZZER_ON`, `BUZZER_OFF`, `SET_MODE`, `REBOOT`).

## Configuration & CLI Flags

Set environment variables (never commit tokens):

```powershell
$env:WATCH_USB_PORT = "COM4"            # Preferred/fallback COM port (also honors COM_PORT / WATCH_COM_PORT)
$env:WATCH_USB_AUTO_DISCOVER = "true"   # Auto-detect CH340 (VID 1A86:7523); set "false" to lock strictly to WATCH_USB_PORT
$env:BAUD_RATE = "115200"
$env:BACKEND_URL = "http://127.0.0.1:3000"
$env:DEVICE_ID = "WATCH-CAM-001"
$env:API_DEVICE_TOKEN = "<your-server-device-token>"
```

CLI override flags:

- `--port COM7` — Override the preferred/fallback COM port (`WATCH_USB_PORT` / `COM4`).
- `--no-auto-discover` — Disable CH340 auto-discovery and strictly connect to `--port`.
- `--baud 115200` — Serial baud rate.
- `--backend-url http://127.0.0.1:3000` — Target W.A.T.C.H Next.js backend URL.
- `--device-id WATCH-CAM-001` — Target device identifier.

## Setup & Usage

```powershell
py -m pip install -r tools/usb_bridge/requirements.txt
py tools/usb_bridge/bridge.py
```

Or use `.\start-watch-usb.ps1` (supports `-ComPort COM7` and `-NoAutoDiscover`) from the repository root.

## Testing

```powershell
py -m unittest discover -s tools/usb_bridge -p "test_*.py" -v
```

