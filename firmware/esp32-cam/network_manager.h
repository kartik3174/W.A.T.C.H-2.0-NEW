#ifndef NETWORK_MANAGER_H
#define NETWORK_MANAGER_H

#include <WiFi.h>
#include <ESPmDNS.h>
#include <WebServer.h>
#include "esp_camera.h"

// MJPEG Stream constants
#define PART_BOUNDARY "123456789000000000000987654321"
static const char* _STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char* _STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char* _STREAM_PART = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

class NetworkManager {
private:
  const char* _ssid;
  const char* _password;
  const char* _deviceId;
  WebServer* _server;
  bool _isConnected;
  unsigned long _lastReconnectAttempt;

public:
  NetworkManager(const char* ssid, const char* password, const char* deviceId, uint16_t port = 80)
    : _ssid(ssid), _password(password), _deviceId(deviceId), _isConnected(false), _lastReconnectAttempt(0) {
    _server = new WebServer(port);
  }

  ~NetworkManager() {
    delete _server;
  }

  bool begin() {
    Serial.printf("[Network] Connecting to Wi-Fi SSID: %s\n", _ssid);
    WiFi.mode(WIFI_STA);
    WiFi.begin(_ssid, _password);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 25) {
      delay(500);
      Serial.print(F("."));
      attempts++;
    }

    if (WiFi.status() == WL_CONNECTED) {
      _isConnected = true;
      Serial.println(F("\n[Network] Wi-Fi connected successfully!"));
      Serial.printf("[Network] IP Address: %s\n", WiFi.localIP().toString().c_str());
      Serial.printf("[Network] RSSI: %d dBm\n", WiFi.RSSI());

      // Start mDNS responder for local discovery
      char mdnsName[32];
      snprintf(mdnsName, sizeof(mdnsName), "watch-%s", _deviceId);
      for (size_t i = 0; i < strlen(mdnsName); i++) {
        if (mdnsName[i] >= 'A' && mdnsName[i] <= 'Z') mdnsName[i] += 32; // Lowercase
      }

      if (MDNS.begin(mdnsName)) {
        MDNS.addService("http", "tcp", 80);
        MDNS.addServiceTxt("http", "tcp", "device_id", _deviceId);
        MDNS.addServiceTxt("http", "tcp", "model", "ESP32-CAM");
        Serial.printf("[Network] mDNS responder started: http://%s.local\n", mdnsName);
      }

      return true;
    } else {
      Serial.println(F("\n[Network] Wi-Fi connection timed out. Starting offline cycle."));
      _isConnected = false;
      return false;
    }
  }

  void setupRoutes(
    std::function<void()> onStatusHandler,
    std::function<void()> onSensorsHandler,
    std::function<void()> onCaptureHandler,
    std::function<void()> onStreamHandler,
    std::function<void()> onBuzzerOnHandler = nullptr,
    std::function<void()> onBuzzerOffHandler = nullptr
  ) {
    // Enable collection of security headers for authentication validation
    const char* headerkeys[] = {"X-Device-Token", "Authorization"};
    _server->collectHeaders(headerkeys, 2);

    _server->on("/", HTTP_GET, onStatusHandler);
    _server->on("/status", HTTP_GET, onStatusHandler);
    _server->on("/sensors", HTTP_GET, onSensorsHandler);
    _server->on("/capture", HTTP_GET, onCaptureHandler);
    _server->on("/stream", HTTP_GET, onStreamHandler);

    if (onBuzzerOnHandler) {
      _server->on("/buzzer/on", HTTP_GET, onBuzzerOnHandler);
      _server->on("/buzzer/on", HTTP_POST, onBuzzerOnHandler);
    }
    if (onBuzzerOffHandler) {
      _server->on("/buzzer/off", HTTP_GET, onBuzzerOffHandler);
      _server->on("/buzzer/off", HTTP_POST, onBuzzerOffHandler);
    }

    // Global CORS pre-flight handler
    _server->onNotFound([this]() {
      if (_server->method() == HTTP_OPTIONS) {
        _server->sendHeader("Access-Control-Allow-Origin", "*");
        _server->sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        _server->sendHeader("Access-Control-Allow-Headers", "*");
        _server->send(204);
      } else {
        _server->sendHeader("Access-Control-Allow-Origin", "*");
        _server->send(404, "application/json", "{\"error\":\"Endpoint not found\"}");
      }
    });

    _server->begin();
    Serial.println(F("[Network] Local HTTP endpoints registered on port 80."));
  }

  void handleClient() {
    _server->handleClient();
  }

  void checkConnection() {
    if (WiFi.status() != WL_CONNECTED) {
      _isConnected = false;
      unsigned long now = millis();
      if (now - _lastReconnectAttempt > 10000) {
        _lastReconnectAttempt = now;
        Serial.println(F("[Network] Connection lost! Reconnecting to Wi-Fi..."));
        WiFi.disconnect();
        WiFi.reconnect();
      }
    } else {
      _isConnected = true;
    }
  }

  bool isConnected() const {
    return (WiFi.status() == WL_CONNECTED);
  }

  String getIpAddress() const {
    return WiFi.localIP().toString();
  }

  int32_t getRssi() const {
    return WiFi.RSSI();
  }

  WebServer* getServer() {
    return _server;
  }
};

#endif // NETWORK_MANAGER_H
