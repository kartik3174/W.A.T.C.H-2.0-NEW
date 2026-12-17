
// =========================================================================
// W.A.T.C.H. v2.0
// Wildlife AI Tracking & Conservation Hub
//
// Hardware:
//   - AI-Thinker ESP32-CAM
//   - AI-Thinker ESP32-CAM with OV3660 camera
//   - HC-SR501 PIR Motion Sensor
//   - DHT11 Temperature & Humidity Sensor
//
// Features:
//   - Camera initialization and JPEG capture
//   - PIR motion detection
//   - DHT11 telemetry
//   - Local HTTP server
//   - MJPEG live streaming
//   - Secure backend registration
//   - Device heartbeat
//   - Motion event and image upload
// =========================================================================

#include <Arduino.h>
#include <string.h>
#include <math.h>

#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include "esp_core_dump.h"

// Always use the actual configuration when available.
#if __has_include("config.h")
  #include "config.h"
#else
  #include "config.example.h"
  #warning "Using config.example.h - configure real hardware credentials."
#endif

#include "camera_manager.h"
#include "sensor_manager.h"
#include "motion_manager.h"
#include "network_manager.h"
#include "api_manager.h"
#include "usb_serial_protocol.h"
#include "offline_queue.h"

// =========================================================================
// COMPONENT SINGLETONS
// =========================================================================

CameraManager camera;

SensorManager sensor(
  DHT_SENSOR_PIN,
  DHT_SENSOR_TYPE,
  SENSOR_SAMPLE_RATE_MS
);

MotionManager motion(
  PIR_MOTION_PIN,
  DEVICE_ID,
  MOTION_COOLDOWN_MS,
  MOTION_DEBOUNCE_MS
);

WatchNetworkManager network(
  WIFI_SSID,
  WIFI_PASSWORD,
  DEVICE_ID,
  80
);

ApiManager api(
  BACKEND_BASE_URL,
  API_DEVICE_TOKEN,
  DEVICE_ID
);

UsbSerialProtocol usbProtocol(
  &Serial,
  DEVICE_ID
);

OfflineRingBuffer offlineQueue;

// =========================================================================
// GLOBAL STATE
// =========================================================================

unsigned long lastHeartbeatTime = 0;
unsigned long lastRegistrationAttempt = 0;

bool backendRegistered = false;
bool cameraInitialized = false;
bool wifiInitialized = false;
uint8_t activeCommMode = COMM_MODE;

bool pendingUsbSnapshot = false;
bool pendingUsbStatus = false;
bool pendingUsbReboot = false;
bool usbStreamActive = false;
unsigned long usbStreamStartedMs = 0;
unsigned long usbStreamLastFrameMs = 0;
uint32_t usbSnapshotCounter = 0;
uint32_t usbPreviewCounter = 0;
char pendingSnapshotReqId[48] = "";

static constexpr unsigned long USB_STREAM_TIMEOUT_MS = 60000;
static constexpr unsigned long USB_STREAM_INTERVAL_MS = 333;

SemaphoreHandle_t cameraMutex = nullptr;

static unsigned long registrationRetryDelayMs = 5000;

// =========================================================================
// FUNCTION DECLARATIONS
// =========================================================================

void checkAndCleanCoreDump();
void handleStatus();
void handleSensors();
void handleCapture();

void handleBuzzerOn();
void handleBuzzerOff();

void onMotionDetected(const char* eventId);
void onUsbCommand(const char* jsonPayload, uint32_t seq);
void processPendingUsbTasks();
void drainOfflineQueue(bool usbPreferred);
bool captureAndSendUsbSnapshot(const char* imageId, const char* eventId, bool isMotion);
uint8_t* copyCameraFrameToBuffer(camera_fb_t* fb, size_t* outLen, uint16_t* outW, uint16_t* outH);

void setStatusLed(bool on);
void printTokenDiagnostics();

bool acquireCameraLock(uint32_t timeoutMs);
void releaseCameraLock();

bool registerBackendDevice();

// =========================================================================
// TOKEN DIAGNOSTICS
// =========================================================================

void printTokenDiagnostics() {

  Serial.println();
  Serial.println(F("========== CONFIG DIAGNOSTICS =========="));

  Serial.printf(
    "[CONFIG] Device ID: %s\n",
    DEVICE_ID
  );

  Serial.printf(
    "[CONFIG] Backend URL: %s\n",
    BACKEND_BASE_URL
  );

  Serial.printf(
    "[CONFIG] Compiled token length: %u\n",
    (unsigned)strlen(API_DEVICE_TOKEN)
  );

  Serial.printf(
    "[CONFIG] ApiManager token length: %u\n",
    api.getTokenLength()
  );

  Serial.println(F("[CONFIG] Token contents: HIDDEN"));

  Serial.println(F("========================================"));
  Serial.println();
}

// =========================================================================
// STATUS LED
// =========================================================================

void setStatusLed(bool on) {

  // AI-Thinker onboard red LED is active LOW.
  digitalWrite(
    ONBOARD_LED_PIN,
    on ? LOW : HIGH
  );
}

// =========================================================================
// CAMERA MUTEX
// =========================================================================

bool acquireCameraLock(uint32_t timeoutMs) {

  if (cameraMutex == nullptr) {
    Serial.println(F("[Camera] ERROR: Camera mutex unavailable."));
    return false;
  }

  return xSemaphoreTake(
    cameraMutex,
    pdMS_TO_TICKS(timeoutMs)
  ) == pdTRUE;
}

void releaseCameraLock() {

  if (cameraMutex != nullptr) {
    xSemaphoreGive(cameraMutex);
  }
}

// =========================================================================
// CORE DUMP FLASH CLEANUP
// =========================================================================

void checkAndCleanCoreDump() {
  esp_err_t err = esp_core_dump_image_check();
  if (err == ESP_ERR_INVALID_SIZE || err == ESP_ERR_INVALID_CRC || (err != ESP_OK && err != ESP_ERR_NOT_FOUND)) {
    Serial.println(F("[Boot] Corrupt core dump partition data detected. Clearing stale partition..."));
    esp_core_dump_image_erase();
    Serial.println(F("[Boot] Stale core dump data cleared successfully."));
  } else if (err == ESP_OK) {
    Serial.println(F("[Boot] Core dump present in flash. Clearing to preserve partition cleanliness..."));
    esp_core_dump_image_erase();
  }
}

// =========================================================================
// BACKEND REGISTRATION
// =========================================================================

bool registerBackendDevice() {

  if (!network.isConnected()) {
    Serial.println(F("[API] Cannot register: Wi-Fi disconnected."));
    return false;
  }

  Serial.println(F("[Boot] Registering with W.A.T.C.H backend..."));

  Serial.printf(
    "[API DEBUG] Firmware token length: %u\n",
    api.getTokenLength()
  );

  const char* sensorName = camera.isReady() ? camera.getSensorModel() : CAMERA_SENSOR_NAME;

  bool result = api.registerDevice(
    network.getIpAddress(),
    WiFi.macAddress(),
    FIRMWARE_VERSION,
    sensorName
  );

  if (result) {

    backendRegistered = true;
    registrationRetryDelayMs = 5000;

    Serial.println(F("[API] Backend registration successful."));
    Serial.printf(
      "[API] Device ID: %s\n",
      DEVICE_ID
    );

  } else {

    backendRegistered = false;
    registrationRetryDelayMs = min(registrationRetryDelayMs * 2, (unsigned long)120000);

    Serial.println(F("[API] Backend registration failed."));
    Serial.printf("[API] Registration will be retried in %lu seconds.\n", registrationRetryDelayMs / 1000);
  }

  return result;
}

// =========================================================================
// SETUP
// =========================================================================

void setup() {

  Serial.begin(SERIAL_BAUD_RATE);
  delay(1000);

  // Check and clear any corrupted core dump data in flash from previous brownout/bad flashing
  checkAndCleanCoreDump();

  usbProtocol.begin();
  usbProtocol.onCommand(onUsbCommand);
  network.setDeviceToken(API_DEVICE_TOKEN);

  Serial.println();
  Serial.println(F("========================================================"));
  Serial.println(F("       W.A.T.C.H. WILDLIFE IoT NODE v2.0"));
  Serial.println(F("========================================================"));

  Serial.printf(
    "[Boot] Device ID: %s\n",
    DEVICE_ID
  );

  Serial.printf(
    "[Boot] Hardware: %s\n",
    DEVICE_MODEL
  );

  Serial.printf(
    "[Boot] Camera sensor: %s\n",
    CAMERA_SENSOR_NAME
  );

  Serial.printf(
    "[Boot] Firmware version: %s\n",
    FIRMWARE_VERSION
  );

  // 1. Print safe configuration diagnostics.
  printTokenDiagnostics();

  // 2. Initialize camera mutex.
  Serial.println(F("[Boot] Creating camera mutex..."));

  cameraMutex = xSemaphoreCreateMutex();

  if (cameraMutex == nullptr) {
    Serial.println(F("[Boot] WARNING: Camera mutex creation failed."));
  } else {
    Serial.println(F("[Boot] Camera mutex created."));
  }

  // 3. Initialize onboard LED.
  pinMode(ONBOARD_LED_PIN, OUTPUT);
  setStatusLed(true);

  // 4. Initialize buzzer.
  #if ENABLE_BUZZER_ON_DETECT

    pinMode(BUZZER_PIN, OUTPUT);
    digitalWrite(BUZZER_PIN, LOW);

    Serial.println(F("[Boot] Buzzer initialized and silenced."));

  #endif

  // 5. Initialize camera flash.
  #if defined(ENABLE_FLASH_ON_CAPTURE) && ENABLE_FLASH_ON_CAPTURE

    pinMode(FLASH_LIGHT_PIN, OUTPUT);
    digitalWrite(FLASH_LIGHT_PIN, LOW);

    Serial.println(F("[Boot] Camera flash initialized."));

  #endif

  // 6. Initialize camera.
  Serial.printf("[Boot] Initializing %s camera...\n", CAMERA_SENSOR_NAME);

  cameraInitialized = camera.begin(
    STREAM_FRAME_SIZE,
    JPEG_QUALITY_STREAM
  );

  if (cameraInitialized) {

    Serial.printf("[Camera] %s initialized successfully.\n", camera.getSensorModel());

  } else {

    Serial.printf("[Camera] ERROR: %s initialization failed.\n", CAMERA_SENSOR_NAME);
    Serial.println(F("[Camera] Snapshot and MJPEG features unavailable."));
    Serial.println(F("[Boot] Sensor monitoring will continue."));
  }

  // 7. Initialize DHT11.
  Serial.println(F("[Boot] Initializing DHT11 sensor..."));

  sensor.begin();

  // 8. Initialize PIR.
  Serial.println(F("[Boot] Initializing HC-SR501 PIR sensor..."));

  motion.begin();

  motion.onMotionTriggered(onMotionDetected);

  // 9. Validate API configuration.
  if (!api.isReady()) {
    Serial.println(F("[Boot] WARNING: Backend API configuration invalid."));
  }

  // 10. Connect to Wi-Fi (skipped when explicitly configured for USB_SERIAL_MODE).
  if (activeCommMode == COMM_MODE_USB_SERIAL) {
    Serial.println(F("[Boot] USB_SERIAL_MODE active: skipping Wi-Fi initialization."));
    wifiInitialized = false;
    backendRegistered = false;
    setStatusLed(false);
  } else {
    Serial.println(F("[Boot] Connecting to Wi-Fi..."));

    wifiInitialized = network.begin();

    if (wifiInitialized) {

      Serial.println(F("[Network] Wi-Fi connected."));
      Serial.printf(
        "[Network] ESP32 IP: %s\n",
        network.getIpAddress().c_str()
      );

      Serial.printf(
        "[Network] MAC: %s\n",
        WiFi.macAddress().c_str()
      );

      Serial.printf(
        "[Network] RSSI: %d dBm\n",
        network.getRssi()
      );

      // 11. Register local HTTP endpoints.
      network.setupRoutes(
        handleStatus,
        handleSensors,
        handleCapture,
        handleBuzzerOn,
        handleBuzzerOff
      );

      Serial.println(F("[Network] Local HTTP server initialized."));

      if (cameraInitialized) {
        if (network.startStreamServer(cameraMutex)) {
          Serial.printf(
            "[Network] MJPEG stream: http://%s:81/stream\n",
            network.getIpAddress().c_str()
          );
        } else {
          Serial.println(F("[Network] WARNING: Dedicated stream server failed to start."));
        }
      } else {
        Serial.println(F("[Network] Stream server not started: camera unavailable."));
      }

      setStatusLed(false);

      // 12. Register device with backend.
      registerBackendDevice();

      lastRegistrationAttempt = millis();

    } else {

      Serial.println(F("[Boot] Wi-Fi connection failed."));
      Serial.println(F("[Boot] Running with USB/offline transport."));

      backendRegistered = false;
      setStatusLed(false);
    }
  }

  if (activeCommMode != COMM_MODE_WIFI) {
    usbProtocol.sendDeviceInfo(
      DEVICE_MODEL,
      camera.getSensorModel(),
      FIRMWARE_VERSION,
      activeCommMode
    );
  }

  lastHeartbeatTime = millis();

  Serial.println();
  Serial.println(F("========================================================"));
  Serial.println(F("             W.A.T.C.H NODE READY"));
  Serial.println(F("========================================================"));
}

// =========================================================================
// MAIN LOOP
// =========================================================================

void loop() {

  unsigned long now = millis();

  // 0. Pump incoming USB serial frames (COMMAND / ACK).
  if (activeCommMode != COMM_MODE_WIFI) {
    usbProtocol.pumpIncoming();
    processPendingUsbTasks();
  }

  bool usbPreferred = (activeCommMode == COMM_MODE_USB_SERIAL) ||
                      (activeCommMode == COMM_MODE_HYBRID && usbProtocol.isHostConnected());

  // 1. Maintain Wi-Fi and local HTTP server (when not in USB-only mode).
  if (activeCommMode != COMM_MODE_USB_SERIAL) {
    if (network.isConnected()) {
      network.handleClient();
    } else {
      backendRegistered = false;
      network.checkConnection();
    }
  }

  // 2. Update DHT11 environmental readings and sync in real-time.
  static float lastUploadedTemp = -999.0f;
  static float lastUploadedHum = -999.0f;
  static unsigned long lastSensorUploadTime = 0;

  bool newSensorReading = sensor.update();

  if (newSensorReading && sensor.isValid()) {
    float curTemp = sensor.getTemperature();
    float curHum = sensor.getHumidity();

    bool tempChanged = (fabs(curTemp - lastUploadedTemp) >= SENSOR_DELTA_TEMP);
    bool humChanged = (fabs(curHum - lastUploadedHum) >= SENSOR_DELTA_HUM);
    bool forceSyncDue = (now - lastSensorUploadTime >= SENSOR_FORCE_SYNC_MS);
    bool firstUpload = (lastUploadedTemp < -900.0f);

    if (tempChanged || humChanged || forceSyncDue || firstUpload) {
      bool sensorUploadOK = false;

      if (usbPreferred) {
        sensorUploadOK = usbProtocol.sendSensorData(curTemp, curHum, true, now / 1000);
      } else if (activeCommMode != COMM_MODE_USB_SERIAL && network.isConnected() && backendRegistered) {
        if (tempChanged || humChanged) {
          Serial.printf(
            "[Sync] Sensor change detected: %.1f C (was %.1f C), %.1f %% (was %.1f %%). Uploading...\n",
            curTemp, lastUploadedTemp, curHum, lastUploadedHum
          );
        } else {
          Serial.println(F("[Sync] Periodic sensor sync uploading..."));
        }
        sensorUploadOK = api.sendSensorReading(curTemp, curHum, true);
      }

      if (sensorUploadOK) {
        lastUploadedTemp = curTemp;
        lastUploadedHum = curHum;
        lastSensorUploadTime = now;
      } else {
        lastSensorUploadTime = now;
        offlineQueue.enqueueSensor(curTemp, curHum, true, now / 1000);
        if (!usbPreferred && network.isConnected() && backendRegistered) {
          Serial.println(F("[API] Sensor sync upload failed. Queued to offline ring-buffer."));
        }
      }
    }
  }

  // 3. Update PIR motion detection.
  motion.update();

  // 3b. Drain offline ring-buffer chronologically when USB or Wi-Fi is online.
  if (!offlineQueue.isEmpty() && (usbPreferred || (activeCommMode != COMM_MODE_USB_SERIAL && network.isConnected() && backendRegistered))) {
    drainOfflineQueue(usbPreferred);
  }

  // 3c. Throttled USB Live Preview streaming (~3 FPS, auto-stops after 60s inactivity).
  if (usbStreamActive) {
    if (!usbPreferred || (now - usbStreamStartedMs > USB_STREAM_TIMEOUT_MS)) {
      usbStreamActive = false;
      Serial.println(F("[USB-Stream] Live preview stopped (timeout or host disconnected)."));
    } else if (cameraInitialized && (now - usbStreamLastFrameMs >= USB_STREAM_INTERVAL_MS)) {
      usbStreamLastFrameMs = now;
      usbPreviewCounter++;
      char previewId[32];
      snprintf(previewId, sizeof(previewId), "PREVIEW-%lu", static_cast<unsigned long>(usbPreviewCounter));
      captureAndSendUsbSnapshot(previewId, "", false);
    }
  }

  // 4. Periodic backend communication.
  // Retry Wi-Fi registration if not yet registered (with exponential backoff).
  if (activeCommMode != COMM_MODE_USB_SERIAL && !usbPreferred && !backendRegistered && network.isConnected()) {
    if (now - lastRegistrationAttempt >= registrationRetryDelayMs) {
      lastRegistrationAttempt = now;
      registerBackendDevice();
    }
  }

  // Periodic heartbeat (USB prioritized when connected, otherwise Wi-Fi).
  if (now - lastHeartbeatTime >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatTime = now;

    if (usbPreferred) {
      usbProtocol.sendHeartbeat(
        now / 1000,
        network.isConnected() ? network.getRssi() : 0,
        ESP.getFreeHeap(),
        sensor.getTemperature(),
        sensor.getHumidity(),
        sensor.isValid()
      );
    } else if (activeCommMode != COMM_MODE_USB_SERIAL && network.isConnected() && backendRegistered) {
      bool heartbeatOK = api.sendHeartbeat(
        now / 1000,
        network.getRssi(),
        ESP.getFreeHeap(),
        sensor.getTemperature(),
        sensor.getHumidity(),
        sensor.isValid()
      );

      if (!heartbeatOK) {
        Serial.println(F("[API] Heartbeat failed."));
      }
    }
  }

  // 5. Yield to FreeRTOS.
  delay(5);
}

// =========================================================================
// CAMERA BUFFER COPY & USB COMMAND HANDLERS
// =========================================================================

uint8_t* copyCameraFrameToBuffer(camera_fb_t* fb, size_t* outLen, uint16_t* outW, uint16_t* outH) {
  if (fb == nullptr || fb->buf == nullptr || fb->len == 0) {
    return nullptr;
  }

  uint8_t* copyBuf = nullptr;
  if (psramFound()) {
    copyBuf = static_cast<uint8_t*>(ps_malloc(fb->len));
  }
  if (copyBuf == nullptr) {
    copyBuf = static_cast<uint8_t*>(malloc(fb->len));
  }
  if (copyBuf == nullptr) {
    return nullptr;
  }

  memcpy(copyBuf, fb->buf, fb->len);
  *outLen = fb->len;
  *outW = static_cast<uint16_t>(fb->width);
  *outH = static_cast<uint16_t>(fb->height);
  return copyBuf;
}

bool captureAndSendUsbSnapshot(const char* imageId, const char* eventId, bool isMotion) {
  if (!cameraInitialized) {
    usbProtocol.sendError(503, "Camera is not initialized");
    return false;
  }

  if (!acquireCameraLock(1500)) {
    usbProtocol.sendError(503, "Camera is busy");
    return false;
  }

  camera_fb_t* fb = camera.capture();
  uint8_t* imgCopy = nullptr;
  size_t imgLen = 0;
  uint16_t imgW = 0;
  uint16_t imgH = 0;

  if (fb != nullptr) {
    imgCopy = copyCameraFrameToBuffer(fb, &imgLen, &imgW, &imgH);
    camera.release(fb);
    fb = nullptr;
  }

  // Release cameraMutex immediately before blocking USB chunk transfer
  releaseCameraLock();

  if (imgCopy == nullptr || imgLen == 0) {
    if (imgCopy != nullptr) free(imgCopy);
    usbProtocol.sendError(500, "Snapshot capture/allocation failed");
    return false;
  }

  bool ok = usbProtocol.sendJpegSnapshot(
    imageId,
    eventId,
    imgCopy,
    imgLen,
    imgW,
    imgH,
    isMotion
  );

  free(imgCopy);
  return ok;
}

void onUsbCommand(const char* jsonPayload, uint32_t seq) {
  (void)seq;
  if (jsonPayload == nullptr) return;

  if (strstr(jsonPayload, "\"HELLO\"") != nullptr || strstr(jsonPayload, "\"PING\"") != nullptr) {
    usbProtocol.sendDeviceInfo(
      DEVICE_MODEL,
      camera.getSensorModel(),
      FIRMWARE_VERSION,
      activeCommMode
    );
    pendingUsbStatus = true;
  } else if (strstr(jsonPayload, "\"STATUS\"") != nullptr) {
    pendingUsbStatus = true;
  } else if (strstr(jsonPayload, "\"CAPTURE_SNAPSHOT\"") != nullptr) {
    usbSnapshotCounter++;
    snprintf(
      pendingSnapshotReqId,
      sizeof(pendingSnapshotReqId),
      "%s-USB-%lu",
      DEVICE_ID,
      static_cast<unsigned long>(usbSnapshotCounter)
    );
    pendingUsbSnapshot = true;
  } else if (strstr(jsonPayload, "\"BUZZER_ON\"") != nullptr) {
    #if ENABLE_BUZZER_ON_DETECT
      digitalWrite(BUZZER_PIN, HIGH);
    #endif
    pendingUsbStatus = true;
  } else if (strstr(jsonPayload, "\"BUZZER_OFF\"") != nullptr) {
    #if ENABLE_BUZZER_ON_DETECT
      digitalWrite(BUZZER_PIN, LOW);
    #endif
    pendingUsbStatus = true;
  } else if (strstr(jsonPayload, "\"SET_MODE\"") != nullptr) {
    if (strstr(jsonPayload, "\"USB\"") != nullptr) {
      activeCommMode = COMM_MODE_USB_SERIAL;
    } else if (strstr(jsonPayload, "\"WIFI\"") != nullptr) {
      activeCommMode = COMM_MODE_WIFI;
    } else {
      activeCommMode = COMM_MODE_HYBRID;
    }
    pendingUsbStatus = true;
  } else if (strstr(jsonPayload, "\"START_USB_STREAM\"") != nullptr) {
    usbStreamActive = true;
    usbStreamStartedMs = millis();
    usbStreamLastFrameMs = 0;
    usbProtocol.sendCommandAck(seq, "START_USB_STREAM", "USB live preview started");
  } else if (strstr(jsonPayload, "\"STOP_USB_STREAM\"") != nullptr) {
    usbStreamActive = false;
    usbProtocol.sendCommandAck(seq, "STOP_USB_STREAM", "USB live preview stopped");
  } else if (strstr(jsonPayload, "\"REBOOT\"") != nullptr) {
    pendingUsbReboot = true;
  }
}

void drainOfflineQueue(bool usbPreferred) {
  const OfflineQueueItem* item = offlineQueue.peekOldest();
  if (item == nullptr) return;

  bool delivered = false;
  if (item->type == OFFLINE_SENSOR) {
    if (usbPreferred) {
      delivered = usbProtocol.sendSensorData(
        item->temperature,
        item->humidity,
        item->sensorValid,
        item->uptimeSec
      );
    } else {
      delivered = api.sendSensorReading(item->temperature, item->humidity, item->sensorValid);
    }
  } else if (item->type == OFFLINE_MOTION) {
    if (usbPreferred) {
      delivered = usbProtocol.sendMotionEvent(
        item->eventId,
        item->eventId,
        item->temperature,
        item->humidity,
        item->uptimeSec
      );
      if (delivered && item->jpegCopy != nullptr && item->jpegLen > 0) {
        usbProtocol.sendJpegSnapshot(
          item->eventId,
          item->eventId,
          item->jpegCopy,
          item->jpegLen,
          item->width,
          item->height,
          true
        );
      }
    } else {
      delivered = api.sendMotionEventBuffer(
        item->eventId,
        item->temperature,
        item->humidity,
        item->jpegCopy,
        item->jpegLen
      );
    }
  }

  if (delivered) {
    offlineQueue.popOldest();
  }
}

void processPendingUsbTasks() {
  if (pendingUsbStatus) {
    pendingUsbStatus = false;
    usbProtocol.sendDeviceStatus(
      cameraInitialized,
      network.isConnected(),
      network.isConnected() ? network.getIpAddress().c_str() : "0.0.0.0",
      network.isConnected() ? network.getRssi() : 0,
      millis() / 1000,
      ESP.getFreeHeap()
    );
  }

  if (pendingUsbSnapshot) {
    pendingUsbSnapshot = false;
    captureAndSendUsbSnapshot(pendingSnapshotReqId, "", false);
  }

  if (pendingUsbReboot) {
    pendingUsbReboot = false;
    delay(150);
    ESP.restart();
  }
}

// =========================================================================
// MOTION EVENT HANDLER
// =========================================================================

void onMotionDetected(const char* eventId) {

  Serial.println();
  Serial.println(F("[Motion] ===================================="));
  Serial.println(F("[Motion] MOTION DETECTED"));
  Serial.println(F("[Motion] ===================================="));

  if (eventId == nullptr) {
    Serial.println(F("[Motion] Invalid event ID."));
    return;
  }

  Serial.printf(
    "[Motion] Event ID: %s\n",
    eventId
  );

  setStatusLed(true);

  // 1. Activate buzzer.
  #if ENABLE_BUZZER_ON_DETECT

    digitalWrite(BUZZER_PIN, HIGH);

    Serial.println(F("[Alarm] Buzzer activated."));

  #endif

  // 2. Activate flash.
  #if defined(ENABLE_FLASH_ON_CAPTURE) && ENABLE_FLASH_ON_CAPTURE

    digitalWrite(FLASH_LIGHT_PIN, HIGH);
    delay(50);

  #endif

  // 3. Capture image and immediately copy & release cameraMutex before any network/USB I/O.
  uint8_t* imgCopy = nullptr;
  size_t imgLen = 0;
  uint16_t imgW = 0;
  uint16_t imgH = 0;

  if (cameraInitialized) {

    if (acquireCameraLock(1500)) {

      camera_fb_t* fb = camera.capture();
      if (fb != nullptr) {
        imgCopy = copyCameraFrameToBuffer(fb, &imgLen, &imgW, &imgH);
        Serial.printf(
          "[Camera] Image captured: %u bytes (%dx%d)\n",
          (unsigned)fb->len,
          fb->width,
          fb->height
        );
        camera.release(fb);
        fb = nullptr;
      }

      releaseCameraLock();

    } else {

      Serial.println(F("[Camera] Capture skipped: mutex timeout."));
    }

  } else {

    Serial.println(F("[Camera] Capture skipped: camera not initialized."));
  }

  // 4. Turn flash off.
  #if defined(ENABLE_FLASH_ON_CAPTURE) && ENABLE_FLASH_ON_CAPTURE

    digitalWrite(FLASH_LIGHT_PIN, LOW);

  #endif

  // 5. Turn buzzer off.
  #if ENABLE_BUZZER_ON_DETECT

    digitalWrite(BUZZER_PIN, LOW);

    Serial.println(F("[Alarm] Buzzer silenced."));

  #endif

  // 6. Deliver event + snapshot (USB prioritized, Wi-Fi fallback) without holding cameraMutex.
  bool usbPreferred = (activeCommMode == COMM_MODE_USB_SERIAL) ||
                      (activeCommMode == COMM_MODE_HYBRID && usbProtocol.isHostConnected());

  if (usbPreferred) {
    bool sentMeta = usbProtocol.sendMotionEvent(
      eventId,
      eventId,
      sensor.getTemperature(),
      sensor.getHumidity(),
      millis() / 1000
    );
    if (imgCopy != nullptr && imgLen > 0) {
      usbProtocol.sendJpegSnapshot(eventId, eventId, imgCopy, imgLen, imgW, imgH, true);
    }
    Serial.println(sentMeta ? F("[Event] Motion event forwarded over USB.") : F("[Event] USB motion delivery failed."));
  } else if (activeCommMode != COMM_MODE_USB_SERIAL && network.isConnected() && backendRegistered) {
    Serial.println(F("[Event] Uploading motion event via Wi-Fi..."));
    bool uploaded = api.sendMotionEventBuffer(
      eventId,
      sensor.getTemperature(),
      sensor.getHumidity(),
      imgCopy,
      imgLen
    );
    if (uploaded) {
      Serial.println(F("[Event] Motion event uploaded successfully."));
    } else {
      Serial.println(F("[Event] Motion event upload failed."));
    }
  } else {
    offlineQueue.enqueueMotion(
      eventId,
      sensor.getTemperature(),
      sensor.getHumidity(),
      millis() / 1000,
      imgCopy,
      imgLen,
      imgW,
      imgH
    );
    Serial.println(F("[Event] Offline: motion event queued to PSRAM ring-buffer."));
  }

  if (imgCopy != nullptr) {
    free(imgCopy);
    imgCopy = nullptr;
  }

  setStatusLed(false);

  Serial.println(F("[Motion] Event processing completed."));
}

// =========================================================================
// LOCAL HTTP: DEVICE STATUS
// =========================================================================

void handleStatus() {

  WebServer* s = network.getServer();

  if (s == nullptr) {
    return;
  }

  if (!isAuthorizedEndpoint(s)) {
    s->send(401, "application/json", "{\"error\":\"Unauthorized\"}");
    return;
  }

  String json = "{";

  json += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  json += "\"deviceName\":\"" + String(DEVICE_NAME) + "\",";
  json += "\"model\":\"" + String(DEVICE_MODEL) + "\",";
  json += "\"firmwareVersion\":\"" + String(FIRMWARE_VERSION) + "\",";
  json += "\"status\":\"online\",";
  json += "\"backendRegistered\":";
  json += backendRegistered ? "true," : "false,";

  json += "\"cameraInitialized\":";
  json += cameraInitialized ? "true," : "false,";

  json += "\"uptimeSeconds\":" + String(millis() / 1000) + ",";
  json += "\"freeHeap\":" + String(ESP.getFreeHeap()) + ",";
  json += "\"rssi\":" + String(network.getRssi()) + ",";
  json += "\"ipAddress\":\"" + network.getIpAddress() + "\",";
  json += "\"macAddress\":\"" + WiFi.macAddress() + "\",";
  json += "\"motionActive\":";
  json += motion.isMotionActive() ? "true," : "false,";

  json += "\"eventCount\":" + String(motion.getEventCount()) + ",";

  json += "\"sensors\":{";
  json += "\"isValid\":";
  json += sensor.isValid() ? "true," : "false,";

  if (sensor.isValid()) {

    json += "\"temperature\":";
    json += String(sensor.getTemperature(), 1);
    json += ",";

    json += "\"humidity\":";
    json += String(sensor.getHumidity(), 1);

  } else {

    json += "\"temperature\":null,";
    json += "\"humidity\":null";
  }

  json += "}}";

  s->send(200, "application/json", json);
}

// =========================================================================
// LOCAL HTTP: SENSOR DATA
// =========================================================================

void handleSensors() {

  WebServer* s = network.getServer();

  if (s == nullptr) {
    return;
  }

  if (!isAuthorizedEndpoint(s)) {
    s->send(401, "application/json", "{\"error\":\"Unauthorized\"}");
    return;
  }

  String json = "{";

  json += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  json += "\"isValid\":";
  json += sensor.isValid() ? "true," : "false,";

  if (sensor.isValid()) {

    json += "\"temperature\":";
    json += String(sensor.getTemperature(), 1);
    json += ",";

    json += "\"humidity\":";
    json += String(sensor.getHumidity(), 1);

  } else {

    json += "\"temperature\":null,";
    json += "\"humidity\":null";
  }

  json += "}";

  s->send(200, "application/json", json);
}

// =========================================================================
// LOCAL HTTP: ENDPOINT AUTHENTICATION (CONSTANT-TIME)
// =========================================================================

bool isAuthorizedEndpoint(WebServer* s) {

  if (s == nullptr) {
    return false;
  }

  const char* expected = API_DEVICE_TOKEN;
  size_t expectedLen = expected != nullptr ? strlen(expected) : 0;

  // Fail closed when token is missing or is still a placeholder.
  if (expectedLen == 0 ||
      strcmp(expected, "YOUR_SECURE_DEVICE_TOKEN_FROM_SERVER_ENV") == 0) {

    Serial.println(F("[Security] Device token is not configured."));
    return false;
  }

  // Use constant-time comparison on X-Device-Token header.
  if (s->hasHeader("X-Device-Token")) {

    String receivedStr = s->header("X-Device-Token");
    const char* received = receivedStr.c_str();
    size_t receivedLen = receivedStr.length();
    size_t maxLen = receivedLen > expectedLen ? receivedLen : expectedLen;
    volatile uint8_t diff = static_cast<uint8_t>(receivedLen ^ expectedLen);

    for (size_t i = 0; i < maxLen; i++) {
      uint8_t ca = (i < receivedLen) ? static_cast<uint8_t>(received[i]) : 0;
      uint8_t cb = (i < expectedLen) ? static_cast<uint8_t>(expected[i]) : 0;
      diff |= (ca ^ cb);
    }

    if (diff == 0) {
      return true;
    }
  }

  Serial.println(F("[Security] Local endpoint authentication failed."));

  return false;
}

// =========================================================================
// LOCAL HTTP: CAMERA CAPTURE
// =========================================================================

void handleCapture() {

  WebServer* s = network.getServer();

  if (s == nullptr) {
    return;
  }

  if (!isAuthorizedEndpoint(s)) {

    s->send(
      401,
      "application/json",
      "{\"error\":\"Unauthorized\"}"
    );

    return;
  }

  if (!cameraInitialized) {

    s->send(
      503,
      "application/json",
      "{\"error\":\"Camera is not initialized\"}"
    );

    return;
  }

  if (!acquireCameraLock(1500)) {

    s->send(
      503,
      "application/json",
      "{\"error\":\"Camera is busy\"}"
    );

    return;
  }

  camera_fb_t* fb = camera.capture();
  uint8_t* imgCopy = nullptr;
  size_t imgLen = 0;
  uint16_t imgW = 0;
  uint16_t imgH = 0;

  if (fb != nullptr) {
    imgCopy = copyCameraFrameToBuffer(fb, &imgLen, &imgW, &imgH);
    camera.release(fb);
    fb = nullptr;
  }

  releaseCameraLock();

  if (imgCopy == nullptr || imgLen == 0) {
    if (imgCopy != nullptr) free(imgCopy);
    s->send(
      500,
      "application/json",
      "{\"error\":\"Camera capture failed\"}"
    );
    return;
  }

  WiFiClient client = s->client();

  client.print("HTTP/1.1 200 OK\r\n");
  client.print("Content-Type: image/jpeg\r\n");
  client.print("Content-Disposition: inline; filename=capture.jpg\r\n");
  client.printf("Content-Length: %u\r\n", (unsigned)imgLen);
  client.print("Connection: close\r\n\r\n");

  size_t written = client.write(imgCopy, imgLen);

  Serial.printf(
    "[Camera] Snapshot transmitted: %u/%u bytes\n",
    (unsigned)written,
    (unsigned)imgLen
  );

  free(imgCopy);
}

// =========================================================================
// LOCAL HTTP: BUZZER ON
// =========================================================================

void handleBuzzerOn() {

  WebServer* s = network.getServer();

  if (s == nullptr) {
    return;
  }

  if (!isAuthorizedEndpoint(s)) {

    s->send(401, "application/json", "{\"error\":\"Unauthorized\"}");

    return;
  }

  #if ENABLE_BUZZER_ON_DETECT

    digitalWrite(BUZZER_PIN, HIGH);

    Serial.println(F("[Buzzer] Remote activation."));

  #endif

  s->send(
    200,
    "application/json",
    "{\"success\":true,\"buzzer\":true}"
  );
}

// =========================================================================
// LOCAL HTTP: BUZZER OFF
// =========================================================================

void handleBuzzerOff() {

  WebServer* s = network.getServer();

  if (s == nullptr) {
    return;
  }

  if (!isAuthorizedEndpoint(s)) {

    s->send(401, "application/json", "{\"error\":\"Unauthorized\"}");

    return;
  }

  #if ENABLE_BUZZER_ON_DETECT

    digitalWrite(BUZZER_PIN, LOW);

    Serial.println(F("[Buzzer] Remote silenced."));

  #endif

  s->send(
    200,
    "application/json",
    "{\"success\":true,\"buzzer\":false}"
  );
}
