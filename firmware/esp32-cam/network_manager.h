#ifndef NETWORK_MANAGER_H
#define NETWORK_MANAGER_H

#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <WebServer.h>
#include <WiFiServer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/semphr.h>
#include "esp_camera.h"

class WatchNetworkManager {
private:
  const char* _ssid;
  const char* _password;
  const char* _deviceId;

  WebServer* _server;
  WiFiServer* _streamServer;

  bool _isConnected;
  bool _streamTaskStarted;
  unsigned long _lastReconnectAttempt;
  SemaphoreHandle_t _cameraMutex;
  const char* _deviceToken;

  static constexpr uint16_t STREAM_PORT = 81;
  static constexpr uint32_t CAMERA_LOCK_MS = 1200;
  static constexpr uint32_t FRAME_INTERVAL_MS = 100;

  static const char* boundary() {
    return "watch_mjpeg_boundary_7MA4YWxk";
  }

  static bool constantTimeEqual(const char* a, const char* b) {
    if (a == nullptr || b == nullptr) return false;
    size_t lenA = strlen(a);
    size_t lenB = strlen(b);
    size_t maxLen = lenA > lenB ? lenA : lenB;
    volatile uint8_t diff = static_cast<uint8_t>(lenA ^ lenB);
    for (size_t i = 0; i < maxLen; i++) {
      uint8_t ca = (i < lenA) ? static_cast<uint8_t>(a[i]) : 0;
      uint8_t cb = (i < lenB) ? static_cast<uint8_t>(b[i]) : 0;
      diff |= (ca ^ cb);
    }
    return diff == 0 && lenA > 0;
  }

  bool isStreamClientAuthorized(WiFiClient& client) {
    if (_deviceToken == nullptr || strlen(_deviceToken) == 0 ||
        strcmp(_deviceToken, "YOUR_SECURE_DEVICE_TOKEN_FROM_SERVER_ENV") == 0) {
      return false;
    }

    char lineBuf[256];
    size_t pos = 0;
    size_t totalRead = 0;
    bool authorized = false;
    unsigned long start = millis();

    while (client.connected() && (millis() - start < 1500) && totalRead < 2048) {
      if (!client.available()) {
        vTaskDelay(pdMS_TO_TICKS(2));
        continue;
      }

      int c = client.read();
      if (c < 0) break;
      totalRead++;

      if (c == '\r') continue;
      if (c == '\n') {
        lineBuf[pos] = '\0';
        if (pos == 0) {
          // End of HTTP request headers
          break;
        }
        // Match case-insensitive "X-Device-Token:" header
        if (strncasecmp(lineBuf, "X-Device-Token:", 15) == 0) {
          const char* val = lineBuf + 15;
          while (*val == ' ' || *val == '\t') val++;
          if (constantTimeEqual(val, _deviceToken)) {
            authorized = true;
          }
        }
        pos = 0;
      } else if (pos < sizeof(lineBuf) - 1) {
        lineBuf[pos++] = static_cast<char>(c);
      }
    }

    return authorized;
  }

  static bool writeAll(WiFiClient& client, const uint8_t* data, size_t length) {
    size_t sent = 0;
    uint32_t lastProgress = millis();

    while (sent < length && client.connected()) {
      size_t n = client.write(data + sent, length - sent);
      if (n > 0) {
        sent += n;
        lastProgress = millis();
      } else {
        if (millis() - lastProgress > 3500) return false;
        vTaskDelay(pdMS_TO_TICKS(4));
      }
    }
    return sent == length;
  }

  static bool writeText(WiFiClient& client, const char* text) {
    return writeAll(
      client,
      reinterpret_cast<const uint8_t*>(text),
      strlen(text)
    );
  }

  bool streamOneClient(WiFiClient& client) {
    client.setNoDelay(true);
    client.setTimeout(3500);

    if (!isStreamClientAuthorized(client)) {
      writeText(
        client,
        "HTTP/1.1 401 Unauthorized\r\n"
        "Content-Type: application/json\r\n"
        "Connection: close\r\n\r\n"
        "{\"error\":\"Unauthorized\"}"
      );
      client.stop();
      Serial.println(F("[Security] Rejected unauthorized Port 81 stream request."));
      return false;
    }

    const char* header =
      "HTTP/1.1 200 OK\r\n"
      "Content-Type: multipart/x-mixed-replace; boundary=watch_mjpeg_boundary_7MA4YWxk\r\n"
      "Cache-Control: no-store, no-cache, must-revalidate, max-age=0\r\n"
      "Pragma: no-cache\r\n"
      "Connection: close\r\n"
      "X-Content-Type-Options: nosniff\r\n\r\n";

    if (!writeText(client, header)) return false;

    Serial.println(F("[Stream] Authenticated client connected; MJPEG stream started."));

    uint32_t lastFrame = 0;
    uint32_t frameCount = 0;
    int consecutiveFailures = 0;

    while (client.connected() && WiFi.status() == WL_CONNECTED) {
      if (_streamServer != nullptr && _streamServer->hasClient()) {
        Serial.println(F("[Stream] Newer client connection waiting; handing off stream."));
        break;
      }

      uint32_t now = millis();

      if (now - lastFrame < FRAME_INTERVAL_MS) {
        vTaskDelay(pdMS_TO_TICKS(5));
        continue;
      }
      lastFrame = now;

      if (_cameraMutex == nullptr ||
          xSemaphoreTake(_cameraMutex, pdMS_TO_TICKS(CAMERA_LOCK_MS)) != pdTRUE) {
        vTaskDelay(pdMS_TO_TICKS(10));
        continue;
      }

      camera_fb_t* fb = esp_camera_fb_get();
      bool frameSent = false;

      if (fb != nullptr && client.connected()) {
        char partHeader[128];
        int headerLen = snprintf(
          partHeader,
          sizeof(partHeader),
          "--%s\r\nContent-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n",
          boundary(),
          static_cast<unsigned>(fb->len)
        );

        bool headerSent = headerLen > 0 &&
                          static_cast<size_t>(headerLen) < sizeof(partHeader) &&
                          writeAll(
                            client,
                            reinterpret_cast<const uint8_t*>(partHeader),
                            static_cast<size_t>(headerLen)
                          );

        bool imageSent = headerSent &&
                         writeAll(client, fb->buf, fb->len);

        bool terminatorSent = imageSent &&
                              writeText(client, "\r\n");

        frameSent = headerSent && imageSent && terminatorSent;

        if (frameSent) {
          frameCount++;
          consecutiveFailures = 0;
          if (frameCount == 1) {
            Serial.printf(
              "[Stream] First frame sent: %u bytes (%u x %u).\n",
              static_cast<unsigned>(fb->len),
              fb->width,
              fb->height
            );
          }
        }
      }

      if (fb != nullptr) {
        esp_camera_fb_return(fb);
      }
      xSemaphoreGive(_cameraMutex);

      if (!frameSent && client.connected()) {
        consecutiveFailures++;
        if (consecutiveFailures >= 5) {
          Serial.println(F("[Stream] 5 consecutive transmission failures; closing client."));
          break;
        }
        vTaskDelay(pdMS_TO_TICKS(20));
        continue;
      }

      vTaskDelay(pdMS_TO_TICKS(2));
    }

    client.stop();
    Serial.printf(
      "[Stream] Client disconnected. Frames sent: %lu\n",
      static_cast<unsigned long>(frameCount)
    );
    return true;
  }

  static void streamTaskEntry(void* parameter) {
    WatchNetworkManager* self =
      static_cast<WatchNetworkManager*>(parameter);

    for (;;) {
      if (WiFi.status() != WL_CONNECTED) {
        vTaskDelay(pdMS_TO_TICKS(500));
        continue;
      }

      WiFiClient client = self->_streamServer->available();
      if (client) {
        self->streamOneClient(client);
      } else {
        vTaskDelay(pdMS_TO_TICKS(10));
      }
    }
  }

public:
  WatchNetworkManager(
    const char* ssid,
    const char* password,
    const char* deviceId,
    uint16_t port = 80
  )
    : _ssid(ssid),
      _password(password),
      _deviceId(deviceId),
      _server(new WebServer(port)),
      _streamServer(new WiFiServer(STREAM_PORT)),
      _isConnected(false),
      _streamTaskStarted(false),
      _lastReconnectAttempt(0),
      _cameraMutex(nullptr),
      _deviceToken(nullptr) {}

  ~WatchNetworkManager() {
    // Firmware uses a global singleton; destructor is not expected at runtime.
    delete _server;
    delete _streamServer;
  }

  void setDeviceToken(const char* token) {
    _deviceToken = token;
  }

  bool begin() {
    Serial.printf("[Network] Connecting to Wi-Fi SSID: %s\n", _ssid);
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.begin(_ssid, _password);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 25) {
      delay(500);
      Serial.print(F("."));
      attempts++;
    }

    if (WiFi.status() != WL_CONNECTED) {
      Serial.println(F("\n[Network] Wi-Fi connection timed out."));
      _isConnected = false;
      return false;
    }

    _isConnected = true;
    Serial.println(F("\n[Network] Wi-Fi connected successfully!"));
    Serial.printf("[Network] IP Address: %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("[Network] RSSI: %d dBm\n", WiFi.RSSI());

    char mdnsName[32];
    snprintf(mdnsName, sizeof(mdnsName), "watch-%s", _deviceId);
    for (size_t i = 0; i < strlen(mdnsName); i++) {
      if (mdnsName[i] >= 'A' && mdnsName[i] <= 'Z') {
        mdnsName[i] += 32;
      }
    }

    if (MDNS.begin(mdnsName)) {
      MDNS.addService("http", "tcp", 80);
      MDNS.addServiceTxt("http", "tcp", "device_id", _deviceId);
      MDNS.addServiceTxt("http", "tcp", "model", "AI-Thinker ESP32-CAM");
      MDNS.addService("http", "tcp", STREAM_PORT);
      Serial.printf("[Network] mDNS responder: http://%s.local\n", mdnsName);
    }

    return true;
  }

  void setupRoutes(
    std::function<void()> onStatusHandler,
    std::function<void()> onSensorsHandler,
    std::function<void()> onCaptureHandler,
    std::function<void()> onBuzzerOnHandler = nullptr,
    std::function<void()> onBuzzerOffHandler = nullptr
  ) {
    const char* headerkeys[] = {"X-Device-Token", "Authorization"};
    _server->collectHeaders(headerkeys, 2);

    _server->on("/", HTTP_GET, onStatusHandler);
    _server->on("/status", HTTP_GET, onStatusHandler);
    _server->on("/sensors", HTTP_GET, onSensorsHandler);
    _server->on("/capture", HTTP_GET, onCaptureHandler);

    if (onBuzzerOnHandler) {
      _server->on("/buzzer/on", HTTP_POST, onBuzzerOnHandler);
    }
    if (onBuzzerOffHandler) {
      _server->on("/buzzer/off", HTTP_POST, onBuzzerOffHandler);
    }

    _server->onNotFound([this]() {
      if (_server->method() == HTTP_OPTIONS) {
        _server->send(403, "application/json", "{\"error\":\"Cross-origin requests forbidden\"}");
      } else {
        _server->send(404, "application/json", "{\"error\":\"Endpoint not found\"}");
      }
    });

    _server->begin();
    Serial.println(F("[Network] Local HTTP API started on port 80."));
  }

  bool startStreamServer(SemaphoreHandle_t cameraMutex) {
    if (_streamTaskStarted) return true;
    if (WiFi.status() != WL_CONNECTED || cameraMutex == nullptr) {
      Serial.println(F("[Stream] Cannot start: Wi-Fi or camera mutex unavailable."));
      return false;
    }

    _cameraMutex = cameraMutex;
    _streamServer->begin();
    _streamServer->setNoDelay(true);

    BaseType_t result = xTaskCreatePinnedToCore(
      streamTaskEntry,
      "WATCH_MJPEG",
      8192,
      this,
      1,
      nullptr,
      0
    );

    if (result != pdPASS) {
      _streamServer->stop();
      Serial.println(F("[Stream] ERROR: Could not create streaming task."));
      return false;
    }

    _streamTaskStarted = true;
    Serial.printf("[Stream] Dedicated MJPEG server listening on port %u.\n", STREAM_PORT);
    return true;
  }

  void handleClient() {
    if (_server != nullptr) _server->handleClient();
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
    return WiFi.status() == WL_CONNECTED;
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
