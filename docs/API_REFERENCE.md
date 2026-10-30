# W.A.T.C.H. REST API Specification

This document details all HTTP endpoints exposed by the W.A.T.C.H backend for edge IoT devices, AI inference services, and frontend management clients.

---

## 1. Authentication & Security Headers

| Header | Description | Required By |
|---|---|---|
| `Content-Type: application/json` | Standard payload format | All `POST` endpoints |
| `X-Device-Token: <token>` | Scoped token authenticating field IoT hardware (also accepts `Authorization: Bearer <token>`) | Hardware ingestion endpoints (`/api/devices/register`, `/api/devices/heartbeat`, `/api/sensors/ingest`, `/api/events/motion`, `/api/images/upload`) |
| `X-Event-ID: <unique-id>` | Idempotent event key ensuring no duplicate event creation on network retries | `/api/events/motion` |

---

## 2. Device Management Endpoints

### `GET /api/health`
Checks overall platform health and subsystem readiness.

**Response `200 OK`:**
```json
{
  "status": "healthy",
  "version": "1.0.0",
  "mode": "demo", // or "hardware"
  "firebaseConnected": false,
  "timestamp": "2026-10-28T15:20:00.000Z"
}
```

---

### `GET /api/devices`
Retrieves all registered devices.

**Response `200 OK`:**
```json
{
  "devices": [
    {
      "deviceId": "WATCH-CAM-001",
      "deviceName": "North Valley Trail Camera",
      "status": "online",
      "ipAddress": "192.168.1.150",
      "lastSeen": "2026-10-28T15:19:40.000Z",
      "rssi": -62,
      "metadata": {
        "hardwareModel": "AI-Thinker ESP32-CAM",
        "cameraSensor": "OV2640",
        "firmwareVersion": "1.0.0"
      },
      "capabilities": {
        "hasCamera": true,
        "hasPIR": true,
        "hasDHT11": true,
        "supportsMjpegStream": true
      }
    }
  ]
}
```

---

### `POST /api/devices/register`
Announces device boot and registers metadata.

**Request Payload:**
```json
{
  "deviceId": "WATCH-CAM-001",
  "deviceName": "North Valley Trail Camera",
  "ipAddress": "192.168.1.150",
  "macAddress": "24:6F:28:B1:02:AE",
  "firmwareVersion": "1.0.0",
  "capabilities": {
    "hasCamera": true,
    "hasPIR": true,
    "hasDHT11": true,
    "supportsMjpegStream": true
  },
  "metadata": {
    "hardwareModel": "AI-Thinker ESP32-CAM",
    "cameraSensor": "OV2640"
  }
}
```

**Response `200 OK`:**
```json
{
  "success": true,
  "registered": true,
  "deviceId": "WATCH-CAM-001",
  "status": "online"
}
```

---

### `POST /api/devices/heartbeat`
Regular ping sent by ESP32-CAM every 30 seconds.

**Request Payload:**
```json
{
  "deviceId": "WATCH-CAM-001",
  "uptimeSeconds": 3600,
  "rssi": -65,
  "freeHeap": 182400,
  "temperature": 23.4,
  "humidity": 58.2,
  "status": "online"
}
```

**Response `200 OK`:**
```json
{
  "success": true,
  "recordedAt": "2026-10-28T15:20:00.000Z"
}
```

---

### `GET /api/devices/[deviceId]`
Fetches current state, capabilities, and settings for a specific camera node.

---

### `POST /api/devices/probe`
Probes a field device to verify connectivity and discover its capabilities.

**SSRF Protection & Defense in Depth:**
- Validates IPv4 address structure (`0-255` octets).
- Blocks loopback interfaces (`127.0.0.0/8`, `localhost`).
- Blocks cloud metadata and link-local ranges (`169.254.0.0/16`, specifically targeting `169.254.169.254`).
- Blocks zero network (`0.0.0.0/8`), multicast (`224.0.0.0/4`), and broadcast.
- Strictly restricts probe path to `http://<ip>:<port>/status` (default port 80).

**Request Payload:**
```json
{
  "ipAddress": "192.168.1.150",
  "port": 80
}
```

**Response `200 OK`:**
```json
{
  "success": true,
  "reachable": true,
  "device": {
    "deviceId": "WATCH-CAM-001",
    "firmware": "1.0.0",
    "capabilities": {
      "hasCamera": true,
      "hasPIR": true,
      "hasDHT11": true,
      "supportsMjpegStream": true
    }
  }
}
```

---

## 3. Sensor Telemetry Endpoints

### `POST /api/sensors/ingest`
Submits standalone DHT11 sensor readings.

**Request Payload:**
```json
{
  "deviceId": "WATCH-CAM-001",
  "temperature": 24.1,
  "humidity": 55.4,
  "isValid": true
}
```

**Response `201 Created`:**
```json
{
  "success": true,
  "id": "sensor_rec_12345",
  "alertTriggered": false
}
```

---

## 4. Events & Motion Ingestion

### `POST /api/events/motion`
Triggered by ESP32-CAM HC-SR501 PIR motion sensor.

**Headers:**
`X-Event-ID: WATCH-CAM-001-EVT-1698500-001`

**Request Payload:**
```json
{
  "eventId": "WATCH-CAM-001-EVT-1698500-001",
  "deviceId": "WATCH-CAM-001",
  "motionDetected": true,
  "temperature": 21.8,
  "humidity": 62.0,
  "imageBase64": "<optional-jpeg-base64-string>",
  "sdCardSaved": false
}
```

**Idempotency Handling:**
If an event with the same `eventId` is re-transmitted due to network retry, the server returns HTTP `200 OK` with the existing event record instead of creating duplicate records or re-running inference.

**Response `201 Created` / `200 OK`:**
```json
{
  "success": true,
  "eventId": "WATCH-CAM-001-EVT-1698500-001",
  "aiStatus": "completed",
  "detections": [
    {
      "label": "deer",
      "confidence": 0.92,
      "category": "wildlife",
      "box": { "x1": 0.22, "y1": 0.31, "x2": 0.81, "y2": 0.88 }
    }
  ]
}
```

---

### `POST /api/images/upload`
Uploads raw captured frames from field IoT devices or dashboard manual captures.

**Headers:**
- `X-Device-Token: <token>`
- `Content-Type: application/json` or `multipart/form-data`

**Request Payload (JSON):**
```json
{
  "deviceId": "WATCH-CAM-001",
  "eventId": "WATCH-CAM-001-EVT-1698500-001",
  "imageBase64": "<base64-encoded-jpeg-data>"
}
```

**Storage Behavior:**
- When Firebase is configured: uploaded to private Firebase Storage bucket and accessed via signed temporary URLs (7-day validity; no public bucket ACLs).
- In local development mode: saved locally to disk outside the web root at `storage/captures/{deviceId}/{eventId}.jpg`.
- Validates file content using binary magic bytes (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF...WEBP`) and enforces a 5MB maximum file size limit.
- Path traversal protection: rejects identifiers containing `..`, `/`, `\`, or characters outside `^[a-zA-Z0-9_-]{1,64}$`.
- Returns `{ success: true, imageUrl: "/api/images/serve?deviceId=...&eventId=...", isDemo: false }`.

---

### `GET /api/images/serve`
Streams private local capture files securely to authenticated dashboard operators.

**Query Parameters:**
- `deviceId`: Sanitized identifier (`^[a-zA-Z0-9_-]{1,64}$`)
- `eventId`: Sanitized identifier (`^[a-zA-Z0-9_-]{1,64}$`)

**Security Controls:**
- Enforces strict path normalization and verifies that the resolved path is strictly contained within the intended `storage/captures` base directory.
- Sets `X-Content-Type-Options: nosniff` and `Cache-Control: private, max-age=3600`.
- Returns HTTP `400 Bad Request` on path traversal attempts or invalid IDs, and `404 Not Found` if file does not exist.

---

### `GET /api/events`
Lists historical events. Supports filters: `deviceId`, `hasWildlife`, `dateStart`, `dateEnd`, `limit`.

---

## 5. Analytics & Alerts

### `GET /api/analytics/summary`
Returns high-level statistics: total devices, online/offline count, motion events, species breakdown, and environmental averages.

### `GET /api/analytics/environment`
Returns chronological temperature and humidity data points for Recharts.

### `GET /api/alerts`
Returns recent alerts with read/unread statuses.

### `POST /api/alerts`
Configures threshold triggers (e.g. temp > 35°C, humidity < 20%, motion detected, or target species identified).

---

## 6. User Authentication & Role Management

### `POST /api/auth/login`
Authenticates conservation field operators and administrators.

**Request Payload:**
```json
{
  "email": "admin@watch.conservation",
  "password": "ConservationAdmin#2026!"
}
```

**Security Features:**
- PBKDF2/scrypt key derivation with unique per-user cryptographic salt.
- Constant-time verification (`crypto.timingSafeEqual`) to prevent timing side channels.
- Brute-force rate limiting: 5 consecutive failed attempts trigger a 15-minute lockout.
- Issues an `HttpOnly`, `SameSite=Lax`, `Secure` cookie named `watch_session` signed with HMAC-SHA256.

**Response `200 OK`:**
```json
{
  "success": true,
  "user": {
    "id": "usr-admin-001",
    "email": "admin@watch.conservation",
    "name": "Chief Conservation Officer",
    "role": "administrator",
    "organization": "Wildlife Conservation Authority"
  }
}
```

---

### `POST /api/auth/logout`
Terminates operator session and clears the `watch_session` cookie.

---

### `GET /api/auth/session`
Validates the current session token from cookies or `Authorization: Bearer <token>` header, returning authenticated user details.

---

### `GET /api/admin/users`
Lists registered users (requires `administrator` role).

### `POST /api/admin/users`
Creates a new authorized user or operator (requires `administrator` role).

### `DELETE /api/admin/users?id=<userId>`
Deletes a user account (cannot delete the last remaining administrator).
