#ifndef CAMERA_MANAGER_H
#define CAMERA_MANAGER_H

#include <Arduino.h>
#include <string.h>
#include "esp_camera.h"
#include "config.h"

class CameraManager {
private:
  bool _initialized;
  camera_config_t _config;
  uint16_t _sensorPid;
  const char* _sensorModel;

public:
  CameraManager() : _initialized(false), _sensorPid(0), _sensorModel("UNKNOWN") {
    memset(&_config, 0, sizeof(_config));
  }

  bool begin(
    framesize_t initialFrameSize = FRAMESIZE_QVGA,
    int jpegQuality = 12
  ) {
    if (_initialized) {
      Serial.println(F("[Camera] Camera already initialized."));
      return true;
    }

    memset(&_config, 0, sizeof(_config));

    _config.ledc_channel = LEDC_CHANNEL_0;
    _config.ledc_timer = LEDC_TIMER_0;
    _config.xclk_freq_hz = 20000000;

    _config.pin_d0 = Y2_GPIO_NUM;
    _config.pin_d1 = Y3_GPIO_NUM;
    _config.pin_d2 = Y4_GPIO_NUM;
    _config.pin_d3 = Y5_GPIO_NUM;
    _config.pin_d4 = Y6_GPIO_NUM;
    _config.pin_d5 = Y7_GPIO_NUM;
    _config.pin_d6 = Y8_GPIO_NUM;
    _config.pin_d7 = Y9_GPIO_NUM;

    _config.pin_xclk = XCLK_GPIO_NUM;
    _config.pin_pclk = PCLK_GPIO_NUM;
    _config.pin_vsync = VSYNC_GPIO_NUM;
    _config.pin_href = HREF_GPIO_NUM;
    _config.pin_sccb_sda = SIOD_GPIO_NUM;
    _config.pin_sccb_scl = SIOC_GPIO_NUM;
    _config.pin_pwdn = PWDN_GPIO_NUM;
    _config.pin_reset = RESET_GPIO_NUM;

    _config.pixel_format = PIXFORMAT_JPEG;
    _config.frame_size = initialFrameSize;
    _config.jpeg_quality = jpegQuality;

    if (psramFound()) {
      Serial.println(F("[Camera] PSRAM detected; enabling dual PSRAM framebuffers."));
      _config.fb_location = CAMERA_FB_IN_PSRAM;
      _config.fb_count = 2;
      _config.grab_mode = CAMERA_GRAB_LATEST;
    } else {
      Serial.println(F("[Camera] PSRAM not detected; using conservative QVGA."));
      _config.fb_location = CAMERA_FB_IN_DRAM;
      _config.fb_count = 1;
      _config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
      _config.frame_size = FRAMESIZE_QVGA;
      _config.jpeg_quality = 16;
    }

    Serial.println(F("[Camera] Initializing AI-Thinker camera..."));
    Serial.printf("[Camera] PWDN=%d RESET=%d XCLK=%d SDA=%d SCL=%d\n",
                  PWDN_GPIO_NUM, RESET_GPIO_NUM, XCLK_GPIO_NUM,
                  SIOD_GPIO_NUM, SIOC_GPIO_NUM);

    esp_err_t err = esp_camera_init(&_config);
    if (err != ESP_OK) {
      Serial.printf("[Camera] Initialization failed: 0x%x\n", err);
      _initialized = false;
      return false;
    }

    sensor_t* s = esp_camera_sensor_get();
    if (s == nullptr) {
      Serial.println(F("[Camera] ERROR: Sensor handle unavailable."));
      esp_camera_deinit();
      return false;
    }

    Serial.printf("[Camera] Sensor PID: 0x%04X\n", s->id.PID);
    _sensorPid = s->id.PID;
    if (s->id.PID == 0x3660) {
      _sensorModel = "OV3660";
      Serial.println(F("[Camera] Detected OV3660 sensor."));
    } else if (s->id.PID == 0x2642) {
      _sensorModel = "OV2640";
      Serial.println(F("[Camera] Detected OV2640 sensor."));
    } else {
      _sensorModel = "UNKNOWN";
      Serial.println(F("[Camera] Detected an unlisted sensor model."));
    }

    s->set_brightness(s, 0);
    s->set_contrast(s, 0);
    s->set_saturation(s, 0);
    s->set_whitebal(s, 1);
    s->set_awb_gain(s, 1);
    s->set_wb_mode(s, 0);
    s->set_exposure_ctrl(s, 1);
    s->set_gain_ctrl(s, 1);
    s->set_hmirror(s, 0);
    s->set_lenc(s, 1);
    s->set_colorbar(s, 0);

    // Apply sensor-specific orientations
    if (_sensorPid == 0x3660) {
      // OV3660 is mounted inverted relative to OV2640 on AI-Thinker modules
      s->set_vflip(s, 1);
      s->set_brightness(s, 1);
    } else {
      s->set_vflip(s, 0);
    }

    s->set_framesize(s, initialFrameSize);

    _initialized = true;
    Serial.printf("[Camera] %s camera initialization successful.\n", _sensorModel);
    return true;
  }

  uint16_t getSensorPid() const {
    return _sensorPid;
  }

  const char* getSensorModel() const {
    return _sensorModel;
  }

  camera_fb_t* capture() {
    if (!_initialized) {
      Serial.println(F("[Camera] Capture skipped: camera not initialized."));
      return nullptr;
    }

    camera_fb_t* fb = esp_camera_fb_get();
    if (fb == nullptr) {
      Serial.println(F("[Camera] Frame capture failed."));
      return nullptr;
    }

    Serial.printf("[Camera] Image captured: %u bytes, %u x %u\n",
                  static_cast<unsigned>(fb->len), fb->width, fb->height);
    return fb;
  }

  void release(camera_fb_t* fb) {
    if (fb != nullptr) esp_camera_fb_return(fb);
  }

  bool isReady() const {
    return _initialized;
  }

  bool setResolution(framesize_t newSize) {
    if (!_initialized) return false;
    sensor_t* s = esp_camera_sensor_get();
    if (s == nullptr) return false;
    int result = s->set_framesize(s, newSize);
    if (result == 0) {
      Serial.printf("[Camera] Resolution updated to frame size %d\n", (int)newSize);
      return true;
    }
    Serial.println(F("[Camera] Resolution change failed."));
    return false;
  }

  bool setJpegQuality(int quality) {
    if (!_initialized || quality < 8 || quality > 63) return false;
    sensor_t* s = esp_camera_sensor_get();
    if (s == nullptr) return false;
    int result = s->set_quality(s, quality);
    if (result == 0) {
      Serial.printf("[Camera] JPEG quality updated to %d\n", quality);
      return true;
    }
    Serial.println(F("[Camera] JPEG quality change failed."));
    return false;
  }

  void end() {
    if (_initialized) {
      esp_camera_deinit();
      _initialized = false;
      Serial.println(F("[Camera] Camera deinitialized."));
    }
  }
};

#endif // CAMERA_MANAGER_H
