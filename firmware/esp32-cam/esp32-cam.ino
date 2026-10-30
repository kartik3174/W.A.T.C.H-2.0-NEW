// =========================================================================
// W.A.T.C.H. - Wildlife AI Tracking & Conservation Hub
// Firmware for AI-Thinker ESP32-CAM + OV2640 + HC-SR501 PIR + DHT11
// =========================================================================

#include <Arduino.h>

// Attempt to include user's config.h if created, else fallback to config.example.h
#if __has_include("config.h")
  #include "config.h"
#else
  #include "config.example.h"
#endif

#include "camera_manager.h"
#include "sensor_manager.h"
#include "motion_manager.h"
#include "network_manager.h"
#include "api_manager.h"

// Component Singletons
CameraManager camera;
SensorManager sensor(DHT_SENSOR_PIN, DHT_SENSOR_TYPE, SENSOR_SAMPLE_RATE_MS);
MotionManager motion(PIR_MOTION_PIN, DEVICE_ID, MOTION_COOLDOWN_MS, MOTION_DEBOUNCE_MS);
NetworkManager network(WIFI_SSID, WIFI_PASSWORD, DEVICE_ID, 80);
ApiManager api(BACKEND_BASE_URL, API_DEVICE_TOKEN, DEVICE_ID);

unsigned long lastHeartbeatTime = 0;
bool backendRegistered = false;

// Mutex to protect concurrent camera access between MJPEG streaming and PIR capture
SemaphoreHandle_t cameraMutex = NULL;

// Forward Declarations
void handleStatus();
void handleSensors();
void handleCapture();
void handleStream();
void handleBuzzerOn();
void handleBuzzerOff();
void onMotionDetected(const char* eventId);

void setStatusLed(bool on) {
  // AI-Thinker onboard red LED is active LOW (pin 33)
  digitalWrite(ONBOARD_LED_PIN, on ? LOW : HIGH);
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println(F("\n========================================================"));
  Serial.println(F("   W.A.T.C.H. Wildlife IoT Node Starting Up"));
  Serial.printf("   Device ID: %s | Firmware: %s\n", DEVICE_ID, FIRMWARE_VERSION);
  Serial.println(F("========================================================"));

  cameraMutex = xSemaphoreCreateMutex();

  pinMode(ONBOARD_LED_PIN, OUTPUT);
  setStatusLed(true); // Turn on LED during boot

  #if ENABLE_BUZZER_ON_DETECT
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW); // Ensure buzzer is initially silenced
  #endif

  // 1. Initialize OV2640 Camera
  Serial.println(F("[Boot] Initializing camera..."));
  if (!camera.begin(STREAM_FRAME_SIZE, JPEG_QUALITY_STREAM)) {
    Serial.println(F("[Boot] CRITICAL: Camera initialization failed!"));
  }

  // 2. Initialize DHT11 Sensor
  Serial.println(F("[Boot] Initializing DHT11 environmental sensor..."));
  sensor.begin();

  // 3. Initialize PIR Motion Sensor
  Serial.println(F("[Boot] Initializing HC-SR501 PIR sensor..."));
  motion.begin();
  motion.onMotionTriggered(onMotionDetected);

  // 4. Connect to Wi-Fi and Start Web Server
  Serial.println(F("[Boot] Connecting to Wi-Fi..."));
  bool wifiOk = network.begin();

  if (wifiOk) {
    network.setupRoutes(
      handleStatus,
      handleSensors,
      handleCapture,
      handleStream,
      handleBuzzerOn,
      handleBuzzerOff
    );
    setStatusLed(false); // Connected, turn off LED

    // 5. Register with backend
    Serial.println(F("[Boot] Registering with W.A.T.C.H backend..."));
    backendRegistered = api.registerDevice(network.getIpAddress(), WiFi.macAddress(), FIRMWARE_VERSION);
  } else {
    Serial.println(F("[Boot] Running in Standalone Offline Mode. PIR detection active locally."));
  }
}

void loop() {
  // Check Wi-Fi state & handle incoming HTTP requests
  if (network.isConnected()) {
    network.handleClient();
  } else {
    network.checkConnection();
  }

  // 1. Update environmental sensor readings
  sensor.update();

  // 2. Update motion sensor state machine (Autonomous local operation)
  motion.update();

  // 3. Periodic Heartbeat to Backend
  unsigned long now = millis();
  if (now - lastHeartbeatTime >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatTime = now;
    if (network.isConnected()) {
      if (!backendRegistered) {
        backendRegistered = api.registerDevice(network.getIpAddress(), WiFi.macAddress(), FIRMWARE_VERSION);
      }
      unsigned long uptimeSec = now / 1000;
      api.sendHeartbeat(
        uptimeSec,
        network.getRssi(),
        ESP.getFreeHeap(),
        sensor.getTemperature(),
        sensor.getHumidity(),
        sensor.isValid()
      );
    }
  }

  delay(5); // Yield to FreeRTOS watchdog
}

// -------------------------------------------------------------------------
// Motion Event Handler (Invoked when HC-SR501 detects motion)
// -------------------------------------------------------------------------
void onMotionDetected(const char* eventId) {
  // Flash status LED to indicate capture trigger
  setStatusLed(true);

  // 1. SOUND BUZZER: Intruder detected!
  #if ENABLE_BUZZER_ON_DETECT
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, HIGH);
  Serial.println(F("[Alarm] Intruder detected! Alarm buzzer SOUNDING..."));
  #endif

  #if ENABLE_FLASH_ON_CAPTURE
  digitalWrite(FLASH_LIGHT_PIN, HIGH);
  delay(50);
  #endif

  // 2. CAPTURE INTRUDER IMAGE WITH MUTEX LOCK
  camera_fb_t* fb = nullptr;
  if (cameraMutex && xSemaphoreTake(cameraMutex, pdMS_TO_TICKS(1500)) == pdTRUE) {
    fb = camera.capture();
  } else {
    Serial.println(F("[Motion] Mutex timeout; attempting direct capture."));
    fb = camera.capture();
  }

  #if ENABLE_FLASH_ON_CAPTURE
  digitalWrite(FLASH_LIGHT_PIN, LOW);
  #endif

  // 3. SILENCE BUZZER: Turn off immediately when intruder image is captured!
  #if ENABLE_BUZZER_ON_DETECT
  digitalWrite(BUZZER_PIN, LOW);
  Serial.println(F("[Alarm] Intruder image captured successfully. Alarm buzzer SILENCED."));
  #endif

  if (fb) {
    Serial.printf("[Event] Captured photo: %u bytes (%dx%d)\n", fb->len, fb->width, fb->height);

    // Send motion event & sensor telemetry to backend
    if (network.isConnected()) {
      api.sendMotionEvent(eventId, sensor.getTemperature(), sensor.getHumidity(), fb);
    } else {
      Serial.println(F("[Event] Device is offline. Event logged locally."));
    }

    camera.release(fb);
  } else {
    Serial.println(F("[Event] Camera failed to capture photo for motion event!"));
  }

  if (cameraMutex) {
    xSemaphoreGive(cameraMutex);
  }

  setStatusLed(false);
}

// -------------------------------------------------------------------------
// HTTP Handler: /status
// -------------------------------------------------------------------------
void handleStatus() {
  WebServer* s = network.getServer();
  s->sendHeader("Access-Control-Allow-Origin", "*");
  
  String json = "{";
  json += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  json += "\"deviceName\":\"" + String(DEVICE_NAME) + "\",";
  json += "\"model\":\"" + String(DEVICE_MODEL) + "\",";
  json += "\"firmwareVersion\":\"" + String(FIRMWARE_VERSION) + "\",";
  json += "\"status\":\"online\",";
  json += "\"uptimeSeconds\":" + String(millis() / 1000) + ",";
  json += "\"freeHeap\":" + String(ESP.getFreeHeap()) + ",";
  json += "\"rssi\":" + String(network.getRssi()) + ",";
  json += "\"ipAddress\":\"" + network.getIpAddress() + "\",";
  json += "\"macAddress\":\"" + WiFi.macAddress() + "\",";
  json += "\"motionActive\":" + String(motion.isMotionActive() ? "true" : "false") + ",";
  json += "\"eventCount\":" + String(motion.getEventCount()) + ",";
  json += "\"sensors\":{";
  json += "\"isValid\":" + String(sensor.isValid() ? "true" : "false") + ",";
  if (sensor.isValid()) {
    json += "\"temperature\":" + String(sensor.getTemperature(), 1) + ",";
    json += "\"humidity\":" + String(sensor.getHumidity(), 1);
  } else {
    json += "\"temperature\":null,";
    json += "\"humidity\":null";
  }
  json += "}}";

  s->send(200, "application/json", json);
}

// -------------------------------------------------------------------------
// HTTP Handler: /sensors
// -------------------------------------------------------------------------
void handleSensors() {
  WebServer* s = network.getServer();
  s->sendHeader("Access-Control-Allow-Origin", "*");

  String json = "{";
  json += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  json += "\"isValid\":" + String(sensor.isValid() ? "true" : "false") + ",";
  if (sensor.isValid()) {
    json += "\"temperature\":" + String(sensor.getTemperature(), 1) + ",";
    json += "\"humidity\":" + String(sensor.getHumidity(), 1);
  } else {
    json += "\"temperature\":null,";
    json += "\"humidity\":null";
  }
  json += "}";

  s->send(200, "application/json", json);
}

bool isAuthorizedEndpoint(WebServer* s) {
  #ifdef API_DEVICE_TOKEN
  String expected = String(API_DEVICE_TOKEN);
  if (expected.length() > 0 && expected != "YOUR_SECURE_DEVICE_TOKEN_FROM_SERVER_ENV") {
    if (s->hasHeader("X-Device-Token") && s->header("X-Device-Token") == expected) {
      return true;
    }
    if (s->hasArg("token") && s->arg("token") == expected) {
      return true;
    }
    return false;
  }
  #endif
  return true;
}

// -------------------------------------------------------------------------
// HTTP Handler: /capture (Single JPEG Snapshot)
// -------------------------------------------------------------------------
void handleCapture() {
  WebServer* s = network.getServer();
  if (!isAuthorizedEndpoint(s)) {
    s->send(401, "application/json", "{\"error\":\"Unauthorized\",\"message\":\"Authentication token required for remote capture\"}");
    return;
  }

  camera_fb_t* fb = nullptr;
  if (cameraMutex && xSemaphoreTake(cameraMutex, pdMS_TO_TICKS(1000)) == pdTRUE) {
    fb = camera.capture();
  } else {
    fb = camera.capture();
  }

  if (!fb) {
    if (cameraMutex) xSemaphoreGive(cameraMutex);
    s->sendHeader("Access-Control-Allow-Origin", "*");
    s->send(500, "application/json", "{\"error\":\"Camera capture failed\"}");
    return;
  }

  WiFiClient client = s->client();
  client.print("HTTP/1.1 200 OK\r\n");
  client.print("Access-Control-Allow-Origin: *\r\n");
  client.print("Content-Type: image/jpeg\r\n");
  client.print("Content-Disposition: inline; filename=capture.jpg\r\n");
  client.printf("Content-Length: %u\r\n\r\n", fb->len);
  client.write(fb->buf, fb->len);

  camera.release(fb);
  if (cameraMutex) {
    xSemaphoreGive(cameraMutex);
  }
}

// -------------------------------------------------------------------------
// HTTP Handler: /buzzer/on & /buzzer/off
// -------------------------------------------------------------------------
void handleBuzzerOn() {
  WebServer* s = network.getServer();
  if (!isAuthorizedEndpoint(s)) {
    s->send(401, "application/json", "{\"error\":\"Unauthorized\",\"message\":\"Authentication token required for buzzer trigger\"}");
    return;
  }
  #if ENABLE_BUZZER_ON_DETECT
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, HIGH);
  Serial.println(F("[Buzzer] Remote trigger: Buzzer activated"));
  #endif
  s->sendHeader("Access-Control-Allow-Origin", "*");
  s->send(200, "application/json", "{\"buzzer\":true}");
}

void handleBuzzerOff() {
  WebServer* s = network.getServer();
  if (!isAuthorizedEndpoint(s)) {
    s->send(401, "application/json", "{\"error\":\"Unauthorized\",\"message\":\"Authentication token required for buzzer trigger\"}");
    return;
  }
  #if ENABLE_BUZZER_ON_DETECT
  digitalWrite(BUZZER_PIN, LOW);
  Serial.println(F("[Buzzer] Remote trigger: Buzzer silenced"));
  #endif
  s->sendHeader("Access-Control-Allow-Origin", "*");
  s->send(200, "application/json", "{\"buzzer\":false}");
}

// -------------------------------------------------------------------------
// HTTP Handler: /stream (MJPEG Live Camera Stream - Non-Blocking for Sensors)
// -------------------------------------------------------------------------
void handleStream() {
  WebServer* s = network.getServer();
  WiFiClient client = s->client();

  client.print("HTTP/1.1 200 OK\r\n");
  client.print("Access-Control-Allow-Origin: *\r\n");
  client.print("Content-Type: multipart/x-mixed-replace; boundary=123456789000000000000987654321\r\n\r\n");

  unsigned long lastStreamFrameTime = 0;

  // Stream loop with cooperative multitasking:
  // Does NOT starve PIR motion detection, DHT11 sampling, or backend heartbeats!
  while (client.connected()) {
    unsigned long now = millis();

    // 1. Maintain PIR motion sensing state machine during streaming!
    motion.update();

    // 2. Maintain DHT11 environmental sensor sampling during streaming!
    sensor.update();

    // 3. Dispatch backend heartbeats on schedule during active stream viewing!
    if (now - lastHeartbeatTime >= HEARTBEAT_INTERVAL_MS) {
      lastHeartbeatTime = now;
      if (network.isConnected()) {
        unsigned long uptimeSec = now / 1000;
        api.sendHeartbeat(
          uptimeSec,
          network.getRssi(),
          ESP.getFreeHeap(),
          sensor.getTemperature(),
          sensor.getHumidity(),
          sensor.isValid()
        );
      }
    }

    // 4. Rate-limit stream frames to ~15-20 FPS (every 50-65ms) to preserve network & CPU bandwidth
    if (now - lastStreamFrameTime >= 50) {
      lastStreamFrameTime = now;

      camera_fb_t* fb = nullptr;
      if (cameraMutex && xSemaphoreTake(cameraMutex, pdMS_TO_TICKS(150)) == pdTRUE) {
        fb = camera.capture();
      }

      if (fb) {
        client.print("\r\n--123456789000000000000987654321\r\n");
        client.print("Content-Type: image/jpeg\r\n");
        client.printf("Content-Length: %u\r\n\r\n", fb->len);
        client.write(fb->buf, fb->len);
        camera.release(fb);
      }

      if (cameraMutex) {
        xSemaphoreGive(cameraMutex);
      }
    }

    // Yield to FreeRTOS watchdog & network stack
    delay(5);
  }
}
