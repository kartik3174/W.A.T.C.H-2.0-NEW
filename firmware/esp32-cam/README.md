# W.A.T.C.H. ESP32-CAM Firmware Guide

This directory contains the production-ready Arduino firmware for the **W.A.T.C.H** (Wildlife AI Tracking & Conservation Hub) IoT camera node.

---

## 1. Hardware Architecture & Components

| Component | Model / Spec | Purpose |
|---|---|---|
| **MCU & Wi-Fi** | AI-Thinker ESP32-CAM (with 4MB PSRAM) | Central processor, Wi-Fi radio, HTTP endpoints |
| **Camera** | Omnivision OV2640 (2 Megapixel) | Live MJPEG video stream, high-resolution photo capture |
| **Motion Sensor** | HC-SR501 Passive Infrared (PIR) | Autonomous thermal motion detection trigger |
| **Environmental** | DHT11 (or DHT22) | Real-time ambient temperature and relative humidity |
| **Flash / Light** | Onboard High-Power White LED (GPIO 4) | Night illumination for camera snapshots |
| **Status LED** | Onboard Red LED (GPIO 33, active LOW) | Boot and network status indicator |

---

## 2. Pin Mapping & Wiring Diagram

### Critical Pin Reservations on AI-Thinker ESP32-CAM:
Because the OV2640 camera utilizes 16 GPIO pins, only a few external pins are exposed for sensors.

| Peripheral | Board Pin | Notes & Boot Constraints |
|---|---|---|
| **PIR Sensor (HC-SR501)** | `GPIO 13` | Digital Input. Safe to use when microSD is disabled or in 1-bit mode. |
| **DHT11 Sensor Data** | `GPIO 14` | 1-Wire Digital Input with 4.7kΩ pull-up resistor to 3.3V. |
| **Camera XCLK** | `GPIO 0` | Boot strapping pin (must be pulled to GND only during flashing). |
| **Flash LED** | `GPIO 4` | Active HIGH. Avoid pulling high during boot. |
| **Onboard Red LED** | `GPIO 33` | Active LOW. Indicates Wi-Fi connection and capture events. |
| **UART Programming** | `U0TXD (GPIO 1)`, `U0RXD (GPIO 3)` | Used for FTDI serial upload at 115200 baud. |

### Wiring:

```
[HC-SR501 PIR]
  VCC  -----> 5V (ESP32-CAM 5V Pin)
  GND  -----> GND
  OUT  -----> GPIO 13

[DHT11 Sensor]
  VCC  -----> 3.3V (or 5V if module has onboard regulator)
  GND  -----> GND
  DATA -----> GPIO 14 (with 4.7kΩ - 10kΩ resistor connected to 3.3V)

[Power Supply]
  5V Power Adapter (5V / 2A recommended) -----> 5V and GND pins of ESP32-CAM
```

> **IMPORTANT: Power Supply Warning:**
> ESP32-CAM draws up to 310mA during Wi-Fi transmission bursts and 450mA when the camera and flash are active. Do not power the board directly from the 3.3V pin of a cheap FTDI adapter, as it will trigger ESP32 brownout resets (`Brownout detector was triggered`). Always supply a solid 5V / 2A source to the 5V pin.

---

## 3. Arduino IDE Setup & Configuration

1. Install **Arduino IDE** (version 2.0+ or 1.8.x).
2. Open **File > Preferences** and add the ESP32 board manager URL:
   `https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json`
3. Open **Tools > Board > Boards Manager**, search for `esp32` by Espressif, and install version `2.0.14` or newer.
4. Install required libraries from **Tools > Manage Libraries**:
   - `DHT sensor library` by Adafruit
   - `Adafruit Unified Sensor` by Adafruit
5. Configure the board settings under the **Tools** menu:
   - **Board:** `AI Thinker ESP32-CAM`
   - **CPU Frequency:** `240MHz (WiFi/BT)`
   - **Flash Frequency:** `80MHz`
   - **Flash Mode:** `QIO`
   - **Partition Scheme:** `Huge APP (3MB No OTA/1MB SPIFFS)`
   - **Core Debug Level:** `None` (or `Info` for debugging)
   - **PSRAM:** `Enabled`

---

## 4. Flashing Instructions

The AI-Thinker ESP32-CAM does not have a built-in USB port. Use an **FTDI USB-to-UART module**:

1. Connect FTDI to ESP32-CAM:
   - FTDI `VCC (5V)` -> ESP32-CAM `5V`
   - FTDI `GND` -> ESP32-CAM `GND`
   - FTDI `TX`  -> ESP32-CAM `U0RXD`
   - FTDI `RX`  -> ESP32-CAM `U0TXD`
2. **Flash Mode Jumper:**
   - Connect **`GPIO 0` to `GND`** using a jumper wire.
3. Plug the FTDI adapter into your computer.
4. Press the **RESET** button on the ESP32-CAM to enter the bootloader.
5. In Arduino IDE, copy `config.example.h` to `config.h` and update your Wi-Fi credentials and backend IP.
6. Click **Upload**.
7. Once upload is complete:
   - **Disconnect the jumper between `GPIO 0` and `GND`**.
   - Press the **RESET** button to run normal firmware.
   - Open Serial Monitor at **115200 baud** to view boot logs and IP address.

---

## 5. Firmware HTTP Endpoints

When connected to Wi-Fi, the ESP32-CAM serves the following local endpoints:

- `GET /status`: Returns JSON formatted telemetry (uptime, IP, RSSI, heap, sensor health).
- `GET /sensors`: Returns current temperature (°C) and relative humidity (%).
- `GET /capture`: Takes an on-demand snapshot and returns a JPEG image.
- `GET /stream`: MJPEG live camera stream accessible by browser at `http://<device-ip>/stream`.

---

## 6. Standalone vs Connected Behavior

- **Connected to Wi-Fi:** Sends 30s heartbeats to W.A.T.C.H backend, responds to live stream requests, and posts motion events with sensor readings immediately.
- **Offline / Disconnected:** PIR motion detection and local debounce logic continue running autonomously on the ESP32 hardware without hanging or failing.
