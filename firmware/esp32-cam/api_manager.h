
#ifndef API_MANAGER_H
#define API_MANAGER_H

#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <esp_camera.h>
#include <mbedtls/base64.h>
#include <math.h>
#include <stdlib.h>

class ApiManager {
private:
  String _baseUrl;
  String _deviceToken;
  String _deviceId;

static constexpr uint32_t REGISTRATION_TIMEOUT_MS = 5000;
static constexpr uint32_t HEARTBEAT_TIMEOUT_MS = 2500;
static constexpr uint32_t SENSOR_TIMEOUT_MS = 2500;
static constexpr uint32_t MOTION_TIMEOUT_MS = 15000;

  bool initConnection(
    HTTPClient& http,
    WiFiClient& plainClient,
    WiFiClientSecure& secureClient,
    const String& url
  ) {
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println(F("[API] Wi-Fi disconnected."));
      return false;
    }

    if (url.startsWith("https://")) {
      #ifdef BACKEND_ROOT_CA
        secureClient.setCACert(BACKEND_ROOT_CA);
      #else
        Serial.println(
          F("[API] HTTPS requested but BACKEND_ROOT_CA is not configured.")
        );
        return false;
      #endif

      return http.begin(secureClient, url);
    }

    if (url.startsWith("http://")) {
      http.setReuse(false);
      return http.begin(plainClient, url);
    }

    Serial.println(F("[API] Invalid backend URL scheme."));
    return false;
  }

  void addCommonHeaders(HTTPClient& http) {
    http.addHeader("Content-Type", "application/json");
    http.addHeader("Accept", "application/json");
    http.addHeader("Connection", "close");

    // Do not print the actual credential.
    http.addHeader("X-Device-Token", _deviceToken);
  }

  void logHttpResult(
    const char* operation,
    int httpCode,
    HTTPClient& http
  ) {
    if (httpCode < 0) {
      Serial.printf(
        "[API] %s connection failed: %s (code %d)\n",
        operation,
        http.errorToString(httpCode).c_str(),
        httpCode
      );
      return;
    }

    String response = http.getString();

    Serial.printf(
      "[API] %s failed: HTTP %d\n",
      operation,
      httpCode
    );

    if (response.length() > 0) {
      Serial.printf(
        "[API] Server response: %s\n",
        response.c_str()
      );
    }
  }

  bool isConfigurationValid() {
    if (_baseUrl.isEmpty()) {
      Serial.println(F("[API] Backend URL is empty."));
      return false;
    }

    if (_deviceId.isEmpty()) {
      Serial.println(F("[API] Device ID is empty."));
      return false;
    }

    if (_deviceToken.isEmpty()) {
      Serial.println(F("[API] Device token is empty."));
      return false;
    }

    if (_deviceToken == "YOUR_SECURE_DEVICE_TOKEN_FROM_SERVER_ENV") {
      Serial.println(F("[API] Device token is still a placeholder."));
      return false;
    }

    return true;
  }

public:

  ApiManager(
    const String& baseUrl,
    const String& deviceToken,
    const String& deviceId
  )
    : _baseUrl(baseUrl),
      _deviceToken(deviceToken),
      _deviceId(deviceId) {}

  // Safe diagnostic getter. Never returns the actual token.
  unsigned int getTokenLength() const {
    return _deviceToken.length();
  }

  bool isReady() {
    return isConfigurationValid();
  }

  // --------------------------------------------------
  // DEVICE REGISTRATION
  // --------------------------------------------------

  bool registerDevice(
    const String& ipAddress,
    const String& macAddress,
    const String& fwVersion,
    const char* cameraSensor = "OV3660"
  ) {
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println(F("[API] Cannot register: Wi-Fi disconnected."));
      return false;
    }

    if (!isConfigurationValid()) {
      return false;
    }

    Serial.println(F("[API] Registering device..."));

    Serial.printf(
      "[API DEBUG] Token length before HTTP header: %u\n",
      getTokenLength()
    );

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;

    String url = _baseUrl + "/api/devices/register";

    if (!initConnection(http, plainClient, secureClient, url)) {
      Serial.println(F("[API] Registration connection initialization failed."));
      return false;
    }

    http.setTimeout(REGISTRATION_TIMEOUT_MS);
    addCommonHeaders(http);

    String payload = "{";

    payload += "\"deviceId\":\"" + _deviceId + "\",";
    payload += "\"deviceName\":\"" + _deviceId + "\",";
    payload += "\"ipAddress\":\"" + ipAddress + "\",";
    payload += "\"macAddress\":\"" + macAddress + "\",";
    payload += "\"firmwareVersion\":\"" + fwVersion + "\",";

    payload +=
      "\"capabilities\":{"
        "\"hasCamera\":true,"
        "\"hasPIR\":true,"
        "\"hasDHT11\":true,"
        "\"hasMicroSD\":false,"
        "\"supportsMjpegStream\":true"
      "},";

    payload +=
      "\"metadata\":{"
        "\"hardwareModel\":\"AI-Thinker ESP32-CAM\","
        "\"cameraSensor\":\"" + String(cameraSensor) + "\""
      "}";

    payload += "}";

    int httpCode = http.POST(payload);

    bool success = (httpCode >= 200 && httpCode < 300);

    if (success) {
      Serial.printf(
        "[API] Device registered successfully (HTTP %d)\n",
        httpCode
      );

      Serial.printf(
        "[API] Registered device ID: %s\n",
        _deviceId.c_str()
      );
    } else {
      logHttpResult("Registration", httpCode, http);
    }

    http.end();
    plainClient.stop();

    return success;
  }

  // --------------------------------------------------
  // DEVICE HEARTBEAT
  // --------------------------------------------------

  bool sendHeartbeat(
    unsigned long uptimeSec,
    int rssi,
    uint32_t freeHeap,
    float temp,
    float hum,
    bool sensorValid
  ) {
    if (WiFi.status() != WL_CONNECTED) {
      return false;
    }

    if (!isConfigurationValid()) {
      return false;
    }

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;

    String url = _baseUrl + "/api/devices/heartbeat";

    if (!initConnection(http, plainClient, secureClient, url)) {
      Serial.println(F("[API] Heartbeat connection failed."));
      return false;
    }

    http.setTimeout(HEARTBEAT_TIMEOUT_MS);
    addCommonHeaders(http);

    String payload = "{";

    payload += "\"deviceId\":\"" + _deviceId + "\",";
    payload += "\"uptimeSeconds\":" + String(uptimeSec) + ",";
    payload += "\"rssi\":" + String(rssi) + ",";
    payload += "\"freeHeap\":" + String(freeHeap) + ",";
    payload += "\"status\":\"online\"";

    if (sensorValid && !isnan(temp)) {
      payload += ",\"temperature\":" + String(temp, 1);
    }

    if (sensorValid && !isnan(hum)) {
      payload += ",\"humidity\":" + String(hum, 1);
    }

    payload += "}";

    int httpCode = http.POST(payload);

    bool success = (httpCode >= 200 && httpCode < 300);

    if (success) {
      Serial.printf(
        "[API] Heartbeat successful (HTTP %d)\n",
        httpCode
      );
    } else {
      logHttpResult("Heartbeat", httpCode, http);
    }

    http.end();
    plainClient.stop();

    return success;
  }

  // --------------------------------------------------
  // SENSOR DATA INGESTION
  // --------------------------------------------------

  bool sendSensorReading(
    float temp,
    float hum,
    bool isValid
  ) {
    if (WiFi.status() != WL_CONNECTED) {
      return false;
    }

    if (!isConfigurationValid()) {
      return false;
    }

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;

    String url = _baseUrl + "/api/sensors/ingest";

    if (!initConnection(http, plainClient, secureClient, url)) {
      Serial.println(F("[API] Sensor endpoint connection failed."));
      return false;
    }

    http.setTimeout(SENSOR_TIMEOUT_MS);
    addCommonHeaders(http);

    String payload = "{";

    payload += "\"deviceId\":\"" + _deviceId + "\",";
    payload += "\"isValid\":" + String(isValid ? "true" : "false");

    if (isValid && !isnan(temp)) {
      payload += ",\"temperature\":" + String(temp, 1);
    }

    if (isValid && !isnan(hum)) {
      payload += ",\"humidity\":" + String(hum, 1);
    }

    payload += "}";

    int httpCode = http.POST(payload);

    bool success = (httpCode >= 200 && httpCode < 300);

    if (success) {
      Serial.printf(
        "[API] Sensor data uploaded (HTTP %d)\n",
        httpCode
      );
    } else {
      logHttpResult("Sensor ingestion", httpCode, http);
    }

    http.end();
    plainClient.stop();

    return success;
  }

  // --------------------------------------------------
  // MOTION EVENT AND IMAGE UPLOAD
  // --------------------------------------------------

  bool sendMotionEvent(
    const char* eventId,
    float temp,
    float hum,
    camera_fb_t* fb
  ) {
    const uint8_t* buf = (fb != nullptr) ? fb->buf : nullptr;
    size_t len = (fb != nullptr) ? fb->len : 0;
    return sendMotionEventBuffer(eventId, temp, hum, buf, len);
  }

  bool sendMotionEventBuffer(
    const char* eventId,
    float temp,
    float hum,
    const uint8_t* imageBuf,
    size_t imageLen
  ) {
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println(
        F("[API] Motion event triggered, but Wi-Fi is disconnected.")
      );
      return false;
    }

    if (!isConfigurationValid()) {
      return false;
    }

    if (eventId == nullptr || strlen(eventId) == 0) {
      Serial.println(F("[API] Invalid motion event ID."));
      return false;
    }

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;

    String url = _baseUrl + "/api/events/motion";

    if (!initConnection(http, plainClient, secureClient, url)) {
      Serial.println(F("[API] Motion event connection failed."));
      return false;
    }

    http.setTimeout(MOTION_TIMEOUT_MS);
    addCommonHeaders(http);

    http.addHeader("X-Event-ID", eventId);

    String payload = "{";

    payload += "\"eventId\":\"" + String(eventId) + "\",";
    payload += "\"deviceId\":\"" + _deviceId + "\",";
    payload += "\"motionDetected\":true";

    if (!isnan(temp)) {
      payload += ",\"temperature\":" + String(temp, 1);
    }

    if (!isnan(hum)) {
      payload += ",\"humidity\":" + String(hum, 1);
    }

    bool imageAttached = false;

    // Attach only a real camera frame.
    if (imageBuf != nullptr && imageLen > 0) {
      size_t encodedLength = 0;

      int result = mbedtls_base64_encode(
        nullptr,
        0,
        &encodedLength,
        imageBuf,
        imageLen
      );

      if (result == MBEDTLS_ERR_BASE64_BUFFER_TOO_SMALL ||
          result == 0) {

        unsigned char* b64buf =
          (unsigned char*)malloc(encodedLength + 1);

        if (b64buf != nullptr) {
          size_t written = 0;

          result = mbedtls_base64_encode(
            b64buf,
            encodedLength + 1,
            &written,
            imageBuf,
            imageLen
          );

          if (result == 0) {
            b64buf[written] = '\0';

            payload += ",\"imageBase64\":\"";
            payload += (const char*)b64buf;
            payload += "\"";

            imageAttached = true;
          } else {
            Serial.printf(
              "[API] Base64 encoding failed: %d\n",
              result
            );
          }

          free(b64buf);
        } else {
          Serial.println(F("[API] Insufficient heap for image encoding."));
        }
      } else {
        Serial.printf(
          "[API] Base64 size calculation failed: %d\n",
          result
        );
      }
    }

    payload += "}";

    Serial.printf(
      "[API] Uploading motion event. Image attached: %s\n",
      imageAttached ? "YES" : "NO"
    );

    int httpCode = http.POST(payload);

    bool success = (httpCode >= 200 && httpCode < 300);

    if (success) {
      Serial.printf(
        "[API] Motion event %s uploaded successfully (HTTP %d)\n",
        eventId,
        httpCode
      );
    } else {
      logHttpResult("Motion event", httpCode, http);
    }

    http.end();
    plainClient.stop();

    return success;
  }
};

#endif // API_MANAGER_H
