# W.A.T.C.H (Wildlife AI Tracking & Conservation Hub)

[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-blue.svg)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-14.2-black.svg)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688.svg)](https://fastapi.tiangolo.com/)
[![ESP32-CAM](https://img.shields.io/badge/Hardware-AI--Thinker%20ESP32--CAM-red.svg)](https://www.espressif.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

An end-to-end, hardware-integrated IoT wildlife tracking and conservation platform. W.A.T.C.H unifies field camera traps powered by the **AI-Thinker ESP32-CAM**, autonomous **HC-SR501 PIR** motion triggers, **DHT11** environmental telemetry, and a decoupled **YOLO** AI species classification service into a professional conservation dashboard.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Monorepo Architecture](#2-monorepo-architecture)
3. [Folder Structure](#3-folder-structure)
4. [Hardware Bill of Materials & Wiring](#4-hardware-bill-of-materials--wiring)
5. [Prerequisites & Installation](#5-prerequisites--installation)
6. [Operating Modes: Demo vs Live Hardware](#6-operating-modes-demo-vs-live-hardware)
7. [Running the Application Locally](#7-running-the-application-locally)
8. [ESP32-CAM Firmware Configuration & Flashing](#8-esp32-cam-firmware-configuration--flashing)
9. [AI Inference Microservice Setup](#9-ai-inference-microservice-setup)
10. [REST API Endpoints](#10-rest-api-endpoints)
11. [Testing & Verification](#11-testing--verification)
12. [Troubleshooting Guide](#12-troubleshooting-guide)
13. [Deployment Guidance](#13-deployment-guidance)

---

## 1. Project Overview

Wildlife monitoring requires reliable field detection, autonomous event capture, low-power operation, and high-confidence species identification without overwhelming biologists with false positives.

### Key Capabilities:
- **Autonomous Edge Triggering:** HC-SR501 PIR motion sensor captures OV2640 camera frames locally, even if the web dashboard or cloud network is offline.
- **Microclimate Telemetry:** Continuous sampling of ambient temperature and relative humidity via DHT11, rejecting invalid readings (`NaN` is never coerced to 0).
- **Live Video Streaming:** Real-time MJPEG-over-HTTP stream directly from the field node to the user's browser.
- **AI Species Classification:** Cloud/Edge Python FastAPI service applying YOLO object detection to identify wildlife species, confidence scores, and normalized bounding boxes.
- **Dual-Mode Operation:** Full development/demo simulation mode with zero-dependency in-memory storage, switchable to authentic hardware mode.
- **Idempotent Ingestion:** Duplicate event prevention for Wi-Fi retries via unique `X-Event-ID` tokens.
- **Conservation-Grade Dashboard:** Dark forest-green interface built with Next.js App Router, Tailwind CSS, Lucide React, and Recharts.

---

## 2. Monorepo Architecture

```
[ Field IoT Node: ESP32-CAM + OV2640 + PIR + DHT11 ]
                  |
     +------------+------------+
     | (MJPEG Stream)          | (Heartbeats & Events)
     v                         v
[ Browser Dashboard ] <---> [ Next.js App Router Backend ]
                                       |
                   +-------------------+-------------------+
                   |                                       |
                   v                                       v
         [ Python Wildlife AI ]                  [ Firestore & Storage ]
         (FastAPI + YOLOv8)                      (or In-Memory Dev Store)
```

Detailed architectural documentation: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 3. Folder Structure

```
WATCH/
├── apps/
│   └── web/                        # Next.js 14 App Router full-stack web app
│       ├── app/                    # Dashboard, devices, monitoring, gallery, API routes
│       ├── components/             # Layout, camera stream, sensors, charts, modals
│       ├── lib/                    # Device, sensor, event, and alert service layers
│       ├── tests/                  # Automated Vitest unit test suite
│       └── package.json
│
├── firmware/
│   └── esp32-cam/                  # Production Arduino C++ firmware
│       ├── esp32-cam.ino           # Main entry point & state machines
│       ├── config.example.h        # Network & pinout configuration template
│       ├── camera_manager.h        # OV2640 initialization & frame buffers
│       ├── sensor_manager.h        # DHT11 sampling & NaN validation
│       ├── motion_manager.h        # PIR debounce & cooldown logic
│       ├── network_manager.h       # Wi-Fi, mDNS discovery, and MJPEG web server
│       ├── api_manager.h           # Backend registration & heartbeat dispatch
│       └── README.md               # Hardware flashing guide
│
├── services/
│   └── wildlife-ai/                # Python FastAPI inference service
│       ├── app/                    # Detector, schemas, config, and endpoints
│       ├── requirements.txt        # Python dependencies
│       └── README.md               # Model weights & training guide
│
├── packages/
│   └── shared-types/               # Shared TypeScript definitions & schemas
│
├── docs/                           # Comprehensive technical guides
│   ├── ARCHITECTURE.md             # Full system architecture
│   ├── HARDWARE_SETUP.md           # Pinouts, wiring diagrams & FTDI flashing
│   ├── API_REFERENCE.md            # HTTP endpoints specification
│   ├── FIREBASE_SETUP.md           # Firestore & Storage configuration
│   ├── AI_SETUP.md                 # YOLO model training & dataset guide
│   └── TESTING_GUIDE.md            # Test commands & validation procedures
│
├── .env.example                    # Environment variable template
├── .gitignore
├── README.md
└── package.json                    # Monorepo workspace configuration
```

---

## 4. Hardware Bill of Materials & Wiring

| Component | ESP32-CAM Pin | Purpose |
|---|---|---|
| **OV2640 Camera** | Dedicated FPC Header | 2MP video streaming and snapshot captures |
| **HC-SR501 PIR Sensor** | `GPIO 13` | Autonomous thermal motion detection trigger |
| **DHT11 Data Line** | `GPIO 14` | Ambient temperature & relative humidity (with 4.7kΩ pull-up) |
| **Onboard Red LED** | `GPIO 33` | Status indicator (Active LOW) |
| **Onboard Flash LED** | `GPIO 4` | Night illumination snapshot flash |
| **Power Supply** | `5V` & `GND` | External 5V / 2A regulated power source |

> **Wiring Safety Note:**
> Never power the ESP32-CAM solely from the 3.3V pin of a cheap USB-UART adapter during video streaming. Always supply a solid 5V source to prevent brownout reset crashes (`Brownout detector was triggered`).

Complete wiring and hardware setup: [docs/HARDWARE_SETUP.md](docs/HARDWARE_SETUP.md).

---

## 5. Prerequisites & Installation

### Requirements:
- **Node.js:** v18.17.0+ or v20+ (tested on Node.js v24)
- **npm:** v9+
- **Python:** 3.10+ (tested on Python 3.13)
- **Arduino IDE / ESP-IDF:** (for flashing physical ESP32-CAM hardware)

### Quick Monorepo Setup:
```bash
# 1. Clone or navigate to the repository
cd WATCH

# 2. Install monorepo dependencies
npm install

# 3. Compile shared TypeScript packages
npx tsc -p packages/shared-types
```

---

## 6. Operating Modes: Demo vs Live Hardware

W.A.T.C.H strictly respects the **Zero-Fabrication Data Policy**:
- **Demo Mode (`NEXT_PUBLIC_WATCH_MODE=demo`):**
  - Renders the dashboard with sample devices, historical trends, and wildlife sightings.
  - Prominently displays an amber **DEMO MODE ACTIVE** banner.
  - Allows UI, Recharts charts, and filters to be explored without physical hardware connected.
- **Live Hardware Mode (`NEXT_PUBLIC_WATCH_MODE=hardware`):**
  - Connects strictly to real registered ESP32-CAM nodes.
  - Displays real-time DHT11 temperature and humidity.
  - Streams actual OV2640 camera video feeds.
  - Displays empty states when no hardware nodes are connected.

Configure the desired mode in `apps/web/.env.local`.

---

## 7. Running the Application Locally

### Starting the Next.js Web Dashboard:
```bash
npm run dev
# Dashboard opens at: http://localhost:3000
```

### Starting the Python Wildlife AI Microservice:
```bash
cd services/wildlife-ai
py -m pip install -r requirements.txt
py -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
# API Docs available at: http://localhost:8000/docs
```

---

## 8. ESP32-CAM Firmware Configuration & Flashing

1. Navigate to `firmware/esp32-cam/`.
2. Copy `config.example.h` to `config.h`.
3. Set your local Wi-Fi credentials and W.A.T.C.H backend server IP:
   ```c
   #define WIFI_SSID        "Your_WiFi_SSID"
   #define WIFI_PASSWORD    "Your_WiFi_Password"
   #define BACKEND_BASE_URL "http://192.168.1.100:3000"
   ```
4. In Arduino IDE, select board **AI Thinker ESP32-CAM**, set Partition Scheme to **Huge APP (3MB No OTA)**, and enable **PSRAM**.
5. Connect **GPIO 0 to GND**, press RESET, and click **Upload**.
6. Remove the jumper from GPIO 0 and press RESET to boot normal firmware.

Detailed firmware guide: [firmware/esp32-cam/README.md](firmware/esp32-cam/README.md).

---

## 9. AI Inference Microservice Setup

The microservice runs YOLO-compatible models. By default, it operates with standard classes and provides a graceful interface if model weights are not yet downloaded.

To deploy a custom wildlife-specialized model:
1. Place trained weights in `services/wildlife-ai/weights/your_model.pt`.
2. Set `MODEL_PATH=weights/your_model.pt` in `services/wildlife-ai/.env`.
3. Restart the service.

Detailed AI guide: [docs/AI_SETUP.md](docs/AI_SETUP.md).

---

## 10. REST API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Health check & operating mode status |
| `GET` | `/api/devices` | List registered camera devices |
| `POST` | `/api/devices/register` | Register new ESP32-CAM node |
| `POST` | `/api/devices/heartbeat` | Ingest periodic 30s ping & battery/telemetry |
| `GET` | `/api/devices/[deviceId]/sensors` | Fetch current DHT11 readings |
| `POST` | `/api/sensors/ingest` | Ingest standalone sensor readings |
| `GET` | `/api/events` | List historical motion events |
| `POST` | `/api/events/motion` | Ingest PIR motion trigger & snapshot |
| `POST` | `/api/images/upload` | Multipart/Base64 upload with magic bytes & containment checks |
| `GET` | `/api/images/serve` | Authenticated streaming for private local captures |
| `POST` | `/api/devices/probe` | SSRF-hardened local device connectivity verification |
| `POST` | `/api/auth/login` | Operator sign-in with PBKDF2/scrypt & HMAC session cookie |
| `POST` | `/api/auth/logout` | Terminate session and clear cookie |
| `GET` | `/api/auth/session` | Inspect active authenticated operator profile |
| `GET` | `/api/admin/users` | Manage authorized users (admin only) |
| `GET` | `/api/analytics/summary` | High-level metrics & counts |
| `GET` | `/api/alerts` | List system notifications & safety alerts |

Complete API specification: [docs/API_REFERENCE.md](docs/API_REFERENCE.md).

---

## 11. Testing & Verification

Run the automated Vitest unit test suite (57 tests across 10 suites):
```bash
npm run test
```

Run TypeScript and ESLint checks:
```bash
npx tsc --noEmit --project apps/web/tsconfig.json
npm run lint --workspace=apps/web
```

Build production bundle:
```bash
npm run build --workspace=apps/web
```

### Verified Test Suites & Cases (57 Passing Tests):
- **Device Authentication & Token Enforcement (`device-auth.test.ts` - 8 tests):** Verifies missing/invalid credentials return `401 Unauthorized` across all 5 device-ingestion endpoints.
- **Storage Security & Path Traversal (`storage-security.test.ts` - 7 tests):** Enforces strict identifier validation, magic byte checking (JPEG/PNG/WebP), size limits, and path containment to prevent directory traversal.
- **SSRF Probe Defense (`probe-ssrf.test.ts` - 7 tests):** Blocks loopback, cloud metadata (`169.254.169.254`), zero network, and invalid IPv4 formats while allowing genuine private LAN subnets.
- **User Authentication & RBAC (`auth.test.ts` - 7 tests):** Tests cryptographic salt separation, PBKDF2 verification, constant-time comparison, HMAC-SHA256 session signatures, and 15-minute brute-force lockout after 5 failed attempts.
- **AI Detection Integrity (`ai-detect.test.ts` - 7 tests):** Verifies simulated passages are restricted to demo mode (`isDemo: true`) and rejected with `403` in hardware mode. Eliminates fabricated synthetic detections and returns HTTP 503 when model weights are missing.
- **Sensor Data Validation (`sensor.test.ts` - 9 tests):** Validates `0°C` freezing readings as genuine, strictly rejects `NaN` readings, and verifies hardware mode returns only genuine data.
- **Device Status & Heartbeat (`device.test.ts` - 4 tests):** Verifies online state for recent heartbeats and offline state for timeouts > 90 seconds.
- **Event Ingestion & Idempotency (`event.test.ts` - 4 tests):** Guarantees duplicate `X-Event-ID` requests return existing records without re-processing.
- **Alert Rules & Deduplication (`alert.test.ts` - 3 tests):** Tests high/freezing temperature alerts and suppresses spam alerts.
- **Analytics Empty Dataset Resilience (`analytics.test.ts` - 1 test):** Confirms summary metrics and charts gracefully render empty states without throwing errors.

Testing documentation: [docs/TESTING_GUIDE.md](docs/TESTING_GUIDE.md).

---

## 12. Troubleshooting Guide

- **Camera Stream Shows Mixed Content Warning:** Modern browsers on HTTPS block unencrypted HTTP video streams from local subnets. When accessing local ESP32-CAM feeds, run W.A.T.C.H on HTTP localhost or deploy a secure local proxy.
- **ESP32-CAM Reboots Repeatedly:** Indicates brownout reset. Connect a dedicated 5V/2A power supply and a 220μF capacitor across 5V and GND.
- **DHT11 Returns NaN:** Verify 4.7kΩ pull-up resistor between GPIO 14 and 3.3V.

---

## 13. Deployment Guidance

- **Docker Compose Stack (`web` + `wildlife-ai`):**
  1. Export required environment variables (`SESSION_SECRET`, `API_DEVICE_TOKEN`, and optional `AI_SERVICE_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_WEBHOOK_URL`) in your shell or `.env` file (never commit secrets).
  2. Build and start both containers:
     ```bash
     docker compose up --build -d
     ```
  3. Snapshot captures persist in `./apps/web/storage/captures` and `./apps/web/storage/uploads`. `wildlife-ai` runs on the internal `watch-internal` network (`http://wildlife-ai:8000`) authenticated via `X-Service-Token`.
  4. **USB Bridge on Windows:** Run `tools/usb_bridge/bridge.py` natively on the Windows host (`.\start-watch-usb.ps1`) rather than inside Docker so it has direct access to the CH340 `COM` port (`VID 1A86:7523`, fallback `COM4`).
- **Frontend & APIs:** Deploy to [Vercel](https://vercel.com/) or a containerized Node.js environment. Set `NEXT_PUBLIC_WATCH_MODE=hardware` and provide Firebase credentials in project settings.
- **Firebase Persistence:** Follow [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md) to configure Cloud Firestore and Storage security rules.
- **Field Station:** Deploy the Python AI service on an edge computer (e.g. Raspberry Pi 5 or NVIDIA Jetson) situated on the same local field network as the ESP32-CAM nodes.
