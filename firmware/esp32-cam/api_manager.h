#ifndef API_MANAGER_H
#define API_MANAGER_H

#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include "esp_camera.h"
#include "mbedtls/base64.h"

class ApiManager {
private:
  String _baseUrl;
  String _deviceToken;
  String _deviceId;

  bool initConnection(HTTPClient& http, WiFiClient& plainClient, WiFiClientSecure& secureClient, const String& url) {
    if (url.startsWith("https://")) {
      #ifdef BACKEND_ROOT_CA
      secureClient.setCACert(BACKEND_ROOT_CA);
      #endif
      return http.begin(secureClient, url);
    }
    return http.begin(plainClient, url);
  }

public:
  ApiManager(const String& baseUrl, const String& deviceToken, const String& deviceId)
    : _baseUrl(baseUrl), _deviceToken(deviceToken), _deviceId(deviceId) {}

  bool registerDevice(const String& ipAddress, const String& macAddress, const String& fwVersion) {
    if (WiFi.status() != WL_CONNECTED) return false;

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;
    String url = _baseUrl + "/api/devices/register";

    if (!initConnection(http, plainClient, secureClient, url)) {
      Serial.println(F("[API] Failed to connect to registration endpoint."));
      return false;
    }

    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", _deviceToken);
    http.setTimeout(5000);

    String payload = "{";
    payload += "\"deviceId\":\"" + _deviceId + "\",";
    payload += "\"deviceName\":\"" + _deviceId + "\",";
    payload += "\"ipAddress\":\"" + ipAddress + "\",";
    payload += "\"macAddress\":\"" + macAddress + "\",";
    payload += "\"firmwareVersion\":\"" + fwVersion + "\",";
    payload += "\"capabilities\":{\"hasCamera\":true,\"hasPIR\":true,\"hasDHT11\":true,\"supportsMjpegStream\":true},";
    payload += "\"metadata\":{\"hardwareModel\":\"AI-Thinker ESP32-CAM\",\"cameraSensor\":\"OV2640\"}";
    payload += "}";

    int httpCode = http.POST(payload);
    bool success = (httpCode >= 200 && httpCode < 300);

    if (success) {
      Serial.printf("[API] Device registered successfully (HTTP %d)\n", httpCode);
    } else {
      Serial.printf("[API] Registration error HTTP %d: %s\n", httpCode, http.getString().c_str());
    }

    http.end();
    return success;
  }

  bool sendHeartbeat(unsigned long uptimeSec, int rssi, uint32_t freeHeap, float temp, float hum, bool sensorValid) {
    if (WiFi.status() != WL_CONNECTED) return false;

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;
    String url = _baseUrl + "/api/devices/heartbeat";

    if (!initConnection(http, plainClient, secureClient, url)) return false;

    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", _deviceToken);
    http.setTimeout(4000);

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
    bool ok = (httpCode >= 200 && httpCode < 300);
    http.end();
    return ok;
  }

  bool sendSensorReading(float temp, float hum, bool isValid) {
    if (WiFi.status() != WL_CONNECTED) return false;

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;
    String url = _baseUrl + "/api/sensors/ingest";

    if (!initConnection(http, plainClient, secureClient, url)) return false;

    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", _deviceToken);
    http.setTimeout(4000);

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
    bool ok = (httpCode >= 200 && httpCode < 300);
    http.end();
    return ok;
  }

  bool sendMotionEvent(const char* eventId, float temp, float hum, camera_fb_t* fb) {
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println(F("[API] Motion event triggered, but Wi-Fi is disconnected!"));
      return false;
    }

    WiFiClient plainClient;
    WiFiClientSecure secureClient;
    HTTPClient http;
    String url = _baseUrl + "/api/events/motion";

    if (!initConnection(http, plainClient, secureClient, url)) {
      Serial.println(F("[API] Could not connect to motion event endpoint."));
      return false;
    }

    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", _deviceToken);
    http.addHeader("X-Event-ID", eventId);
    http.setTimeout(12000);

    // Build payload with sensor telemetry and real base64-encoded frame buffer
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

    if (fb && fb->len > 0) {
      size_t dlen = 0;
      mbedtls_base64_encode(nullptr, 0, &dlen, fb->buf, fb->len);
      unsigned char* b64buf = (unsigned char*)malloc(dlen + 1);
      if (b64buf) {
        size_t written = 0;
        if (mbedtls_base64_encode(b64buf, dlen + 1, &written, fb->buf, fb->len) == 0) {
          b64buf[written] = '\0';
          payload += ",\"imageBase64\":\"" + String((char*)b64buf) + "\"";
        }
        free(b64buf);
      }
    }

    payload += "}";

    int httpCode = http.POST(payload);
    bool success = (httpCode >= 200 && httpCode < 300);

    if (success) {
      Serial.printf("[API] Motion event %s recorded successfully with photo (%u bytes) (HTTP %d)\n", 
                    eventId, fb ? fb->len : 0, httpCode);
    } else {
      Serial.printf("[API] Motion event upload error: HTTP %d\n", httpCode);
    }

    http.end();
    return success;
  }
};

#endif // API_MANAGER_H
