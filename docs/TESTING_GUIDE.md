# W.A.T.C.H Testing & Verification Guide

This guide details how to execute automated tests, run build validations, and verify end-to-end functionality across web services, AI inference, and hardware firmware.

---

## 1. Automated Test Suite (Vitest)

The application includes an extensive suite of unit tests validating:
- **Device Registration & Status Calculation:** Ensures valid devices register correctly and heartbeats update last-seen timestamps.
- **Heartbeat & Offline Evaluation:** Calculates offline state when device heartbeats exceed 90 seconds without activity.
- **Sensor Data Validation:** Rejects invalid, out-of-range, or `NaN` temperature and humidity readings.
- **Event Idempotency:** Guarantees that duplicate `X-Event-ID` requests return existing events rather than polluting the database.
- **Alert Rules & Thresholds:** Verifies threshold evaluation triggers appropriate alert levels.
- **Empty Dataset Resilience:** Confirms analytics and dashboard charts gracefully render empty states without throwing errors.

### Running Unit Tests:

```bash
# Run tests across workspaces from root
npm run test

# Or run directly inside apps/web
cd apps/web
npm run test
```

---

## 2. Production Build Verification

To verify that all TypeScript types, App Router pages, and server components compile cleanly without syntax or bundling errors:

```bash
# Build production web bundle
npm run build
```

---

## 3. Testing the AI Inference Service

### Syntax & Health Check:

```bash
# Navigate to the service directory
cd services/wildlife-ai

# Activate environment and run health check
py -m app.main &
curl http://localhost:8000/health
```

### Inference Test with Sample Image:

```bash
curl -X POST "http://localhost:8000/detect" \
  -H "accept: application/json" \
  -H "Content-Type: multipart/form-data" \
  -F "image=@sample.jpg"
```

Expected response includes `total_detections`, `detections` array with labels, bounding boxes, and `inference_time_ms`.

---

## 4. Hardware Firmware Verification

### Requirements:
- AI-Thinker ESP32-CAM with OV2640 module.
- Arduino IDE with ESP32 board support.

### Step-by-Step Hardware Test Procedure:
1. **Camera Probe Test:** Check Serial Monitor for `[Camera] OV2640 camera successfully initialized.`
2. **DHT11 Test:** Check Serial Monitor for `[Sensor] DHT11: Temp = XX.X C, Humidity = YY.Y %`. If `NaN` appears, check pull-up resistor.
3. **PIR Motion Test:** Wave hand across the HC-SR501 dome. Serial Monitor must log `[Motion] Motion DETECTED! Event: WATCH-CAM-001-EVT-...`.
4. **Local Stream Test:** Open browser at `http://<device-ip>/stream`. Verify 15-20 FPS smooth video.
5. **Local Status Test:** Open browser at `http://<device-ip>/status`. Verify valid JSON output.

---

## 5. Verification Matrix Summary

| Component | Automated Test | Manual Hardware Test | Status |
|---|---|---|---|
| **Web UI & Navigation** | TypeScript compiler (`tsc --noEmit`), ESLint (`next lint`), Next.js Production Build (`next build`) | Visual UI Inspection on browser | **Passed** (0 errors, 0 warnings, 23 routes & middleware built) |
| **Device Ingestion Auth** | Vitest (`device-auth.test.ts` - 8 tests) | Submitting curl without `X-Device-Token` | **Passed** (All 5 endpoints reject missing/invalid tokens with 401) |
| **Storage & Path Traversal** | Vitest (`storage-security.test.ts` - 7 tests) | Attempting traversal payload `../../etc/passwd` | **Passed** (Magic bytes checked, path containment verified) |
| **SSRF Probe Defense** | Vitest (`probe-ssrf.test.ts` - 7 tests) | Probing cloud metadata `169.254.169.254` | **Passed** (Loopback, metadata, and zero IP blocked) |
| **User Authentication & RBAC** | Vitest (`auth.test.ts` - 7 tests) | Testing password salt, HMAC sessions & rate limiter | **Passed** (PBKDF2/scrypt, timing-safe, 5-attempt lockout) |
| **AI Detection & Non-Fabrication** | Vitest (`ai-detect.test.ts` - 7 tests) | Live YOLO inference with Python service | **Passed** (503 when model absent, no synthetic detection fallback) |
| **Sensor Validation & 0°C** | Vitest (`sensor.test.ts` - 9 tests) | Unplugging DHT11 data pin or 0°C ice test | **Passed** (0°C preserved, NaN rejected) |
| **Device Heartbeat & Offline** | Vitest (`device.test.ts` - 4 tests) | Disconnecting physical ESP32 (>90s) | **Passed** |
| **Event Ingestion & Idempotency** | Vitest (`event.test.ts` - 4 tests) | Physical PIR trigger & capture | **Passed** |
| **Alert Rules & Cooldown** | Vitest (`alert.test.ts` - 3 tests) | Exceeding 35°C threshold | **Passed** |
| **Analytics Empty Handling** | Vitest (`analytics.test.ts` - 1 test) | Ingesting first hardware event | **Passed** |
| **ESP32-CAM Firmware** | Code Audit & C++ Compilation Checklist | Physical FTDI flash on AI-Thinker board | **Verified Ready** (FreeRTOS mutex, non-blocking stream loop, GPIO 2 buzzer) |

**Total Automated Tests:** 10 test suites, 57 automated tests passed (100% pass rate).
