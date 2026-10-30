# W.A.T.C.H System Architecture
## Wildlife AI Tracking & Conservation Hub

```
+---------------------------------------------------------------------------------------------------+
|                                      W.A.T.C.H. ECOSYSTEM                                         |
+---------------------------------------------------------------------------------------------------+

 [ HARDWARE LAYER: FIELD DEPLOYMENT ]
 +-------------------------------------------------------------+
 |                   AI-Thinker ESP32-CAM                      |
 |  +--------------------+   +-------------------------------+ |
 |  |  OV2640 Camera     |   |   HC-SR501 PIR Motion Sensor  | |
 |  |  (Live MJPEG Video |   |   (Autonomous GPIO Trigger    | |
 |  |   & Snapshot)      |   |    & Local Debounce State)    | |
 |  +--------------------+   +-------------------------------+ |
 |  +--------------------+   +-------------------------------+ |
 |  |  DHT11 Sensor      |   |   Status & Flash LEDs         | |
 |  |  (Temp & Humidity) |   |   (Visual Indicators)         | |
 |  +--------------------+   +-------------------------------+ |
 +-------------------------------------------------------------+
               |                               |
               | (Direct Local MJPEG Stream)   | (Heartbeats & Motion Events)
               v                               v
 [ LOCAL NETWORK / BROWSER ]         [ BACKEND API LAYER (Next.js) ]
 +---------------------------+       +------------------------------------+
 | User Browser Dashboard    | <---> | Next.js App Router API Routes      |
 | (Dark Forest Green UI)    |       | - /api/devices (Registry/Heartbeat)|
 | - Live Camera Stream      |       | - /api/sensors (Telemetry Ingest)  |
 | - Real-Time Sensor Cards  |       | - /api/events (Motion & Images)    |
 | - Event Gallery & History |       | - /api/analytics (Trends & Counts) |
 | - In-App Alert Bell       |       | - /api/alerts (Threshold Rules)    |
 +---------------------------+       +------------------------------------+
                                                 |               |
               +---------------------------------+               | (Dispatch image)
               |                                                 v
               v                                    [ AI INFERENCE LAYER ]
 [ DATA PERSISTENCE LAYER ]                         +--------------------+
 | Cloud Firestore:                                 | Python FastAPI     |
 | - devices/                                       | - /detect          |
 | - sensorReadings/                                | - /health          |
 | - motionEvents/                                  | - /models          |
 | - wildlifeDetections/                            | +----------------+ |
 | - alerts/                                        | | YOLOv8 Model   | |
 | Firebase Storage:                                | | (Wildlife /    | |
 | - /captures/{deviceId}/{eventId}.jpg             | |  COCO weights) | |
 +--------------------------------------------------+ +----------------+ |
                                                    +--------------------+
```

---

## 1. Architectural Principles

1. **Hardware Independence & Local Autonomy:**
   The ESP32-CAM field unit operates autonomously. If the web browser is closed or the backend is temporarily unreachable, the firmware continues reading PIR triggers, applying debounce/cooldown rules, and logging motion events without hanging or rebooting.

2. **Zero-Fabrication Data Policy:**
   The system strictly differentiates between:
   - **Real Hardware Data:** Received from active ESP32-CAM heartbeats, DHT11 sensors, and OV2640 captures.
   - **Demo/Simulation Data:** Explicitly labelled in the user interface with an omnipresent "DEMO MODE" badge, toggleable in settings. Simulated data is never passed off as live hardware telemetry.

3. **Browser Networking Realism:**
   Browsers cannot scan arbitrary private subnets due to security sandbox boundaries. W.A.T.C.H handles this by:
   - For **Local Operations:** Connecting directly to the ESP32-CAM's announced local IP/mDNS address (`http://watch-cam-001.local` or LAN IP) with full CORS support.
   - For **Cloud Operations:** The ESP32-CAM initiates outbound HTTPS connections to register and send heartbeats to the centralized backend.

4. **Service-Layer Decoupling:**
   The backend implements an abstracted storage and database provider. If Firebase credentials are not yet configured during development, the system falls back to a high-fidelity In-Memory service provider so developers can test and develop without blocker errors.

---

## 2. Component Subsystems

### A. Field IoT Hardware Node (ESP32-CAM)
- **Controller:** AI-Thinker ESP32-CAM with 4MB external PSRAM.
- **Optics:** OV2640 sensor capable of UXGA (1600x1200) down to QVGA.
- **Motion Subsystem:** HC-SR501 PIR sensor on dedicated digital pin `GPIO 13`.
- **Environmental Telemetry:** DHT11 1-wire digital sensor on `GPIO 14`.
- **Local Micro-Server:** Embedded WebServer handling MJPEG streaming (`/stream`), snapshots (`/capture`), and status telemetry (`/status`).

### B. Application Backend (Next.js App Router)
- **API Engine:** Next.js Route Handlers with strict schema validation using Zod.
- **Idempotency Engine:** Prevents duplicate event insertion during Wi-Fi retries by enforcing unique `X-Event-ID` tokens.
- **Device Registry:** Tracks device presence, last-seen timestamps, and marks devices as `offline` if heartbeat exceeds 90 seconds.
- **Alert Dispatcher:** Evaluates incoming temperature, humidity, and motion against user-configured threshold rules and generates notifications.

### C. AI Detection Microservice (FastAPI + YOLO)
- **Service Container:** Independent Python 3.10+ FastAPI server.
- **Model Framework:** YOLOv8-compatible neural detection architecture.
- **Inference Pipeline:** Receives uploaded capture from backend, normalizes bounding box coordinates `(x1, y1, x2, y2)`, classifies category (`wildlife`, `domestic`, `human`, `vehicle`), and returns structured JSON with inference latency in milliseconds.

### D. User Interface (Next.js + Tailwind CSS)
- **Theme:** Dark forest-green conservation aesthetic (`#09110c` deep charcoal background, `#0f1c14` elevated cards, `#10b981` emerald accents).
- **Core Views:**
  1. Overview Dashboard (key stats, live preview, environmental gauges, recent events).
  2. Camera Devices & Discovery (local IP discovery, connect/disconnect, registration).
  3. Live Monitoring (direct camera stream, PTZ/controls, snapshot trigger, latency).
  4. Motion Events & Gallery (filterable grid/list, bounding box overlays, image download).
  5. Environmental Telemetry (real-time DHT11 readings, historical Recharts time-series).
  6. Wildlife Analytics (species breakdown, detection confidence, hourly activity).
  7. Alerts & Notifications (threshold rules, read/unread states).
  8. Device Management & Settings (operating mode switcher, API keys, sensor thresholds).

---

## 3. Data Flow Workflows

### Workflow 1: Boot & Registration
1. ESP32-CAM boots, initializes PSRAM and OV2640 camera.
2. Connects to configured Wi-Fi SSID.
3. Broadcasts mDNS service (`watch-cam-001.local`).
4. Sends `POST /api/devices/register` to the W.A.T.C.H backend.
5. Backend adds/updates device in the registry with status `online` and records `lastSeen`.

### Workflow 2: Motion Detection & AI Pipeline
1. Animal crosses PIR sensor beam -> HC-SR501 transitions `GPIO 13` to HIGH.
2. Firmware debounces signal and checks `MOTION_COOLDOWN_MS` (5000ms).
3. If cooldown has passed, firmware:
   - Captures OV2640 JPEG frame.
   - Generates unique ID: `WATCH-CAM-001-EVT-<timestamp>-<counter>`.
   - Sends `POST /api/events/motion` with telemetry and image.
4. Backend saves image metadata and stores file in Firebase Storage.
5. Backend invokes `POST /detect` on Python AI service.
6. AI service identifies species (e.g. `deer`, confidence `0.92`) and calculates bounding boxes.
7. Backend updates event with AI results and triggers in-app alert if species matches notification rule.
8. Dashboard instantly displays the new capture in the live feed and gallery.
