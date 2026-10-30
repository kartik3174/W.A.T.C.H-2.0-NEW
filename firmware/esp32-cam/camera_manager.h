#ifndef CAMERA_MANAGER_H
#define CAMERA_MANAGER_H

#include "esp_camera.h"
#include <Arduino.h>

#if __has_include("config.h")
  #include "config.h"
#elif __has_include("config.example.h")
  #include "config.example.h"
#endif

class CameraManager {
private:
  bool _initialized;
  camera_config_t _config;

public:
  CameraManager() : _initialized(false) {}

  bool begin(framesize_t initialFrameSize = FRAMESIZE_VGA, int jpegQuality = 12) {
    _config.ledc_channel = LEDC_CHANNEL_0;
    _config.ledc_timer = LEDC_TIMER_0;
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
    _config.xclk_freq_hz = 20000000;
    _config.pixel_format = PIXFORMAT_JPEG;

    // Check if PSRAM is present on AI-Thinker board
    if (psramFound()) {
      Serial.println(F("[Camera] PSRAM found. Configuring high buffer count."));
      _config.frame_size = initialFrameSize;
      _config.jpeg_quality = jpegQuality;
      _config.fb_count = 2;
      _config.grab_mode = CAMERA_GRAB_LATEST;
    } else {
      Serial.println(F("[Camera] Warning: PSRAM not found. Downgrading frame size to QVGA to avoid OOM."));
      _config.frame_size = FRAMESIZE_QVGA;
      _config.jpeg_quality = 16;
      _config.fb_count = 1;
      _config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
    }

    esp_err_t err = esp_camera_init(&_config);
    if (err != ESP_OK) {
      Serial.printf("[Camera] Init failed with error 0x%x\n", err);
      _initialized = false;
      return false;
    }

    sensor_t* s = esp_camera_sensor_get();
    if (s != nullptr) {
      // OV2640 tuning for outdoor wildlife clarity
      s->set_brightness(s, 0);     // -2 to 2
      s->set_contrast(s, 1);       // -2 to 2
      s->set_saturation(s, 0);     // -2 to 2
      s->set_whitebal(s, 1);       // Auto white balance enabled
      s->set_awb_gain(s, 1);
      s->set_wb_mode(s, 0);        // Auto WB
      s->set_exposure_ctrl(s, 1);  // Auto exposure
      s->set_aec2(s, 0);
      s->set_gain_ctrl(s, 1);      // Auto gain
      s->set_agc_gain(s, 0);
      s->set_gainceiling(s, (gainceiling_t)2);
      s->set_bpc(s, 0);
      s->set_wpc(s, 1);
      s->set_raw_gma(s, 1);
      s->set_lenc(s, 1);
      s->set_hmirror(s, 0);
      s->set_vflip(s, 0);
      s->set_dcw(s, 1);
      s->set_colorbar(s, 0);
    }

    _initialized = true;
    Serial.println(F("[Camera] OV2640 camera successfully initialized."));
    return true;
  }

  camera_fb_t* capture() {
    if (!_initialized) {
      Serial.println(F("[Camera] Cannot capture: Camera not initialized."));
      return nullptr;
    }
    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) {
      Serial.println(F("[Camera] Frame buffer capture failed."));
      return nullptr;
    }
    return fb;
  }

  void release(camera_fb_t* fb) {
    if (fb) {
      esp_camera_fb_return(fb);
    }
  }

  bool isReady() const {
    return _initialized;
  }

  bool setResolution(framesize_t newSize) {
    sensor_t* s = esp_camera_sensor_get();
    if (s != nullptr) {
      return (s->set_framesize(s, newSize) == 0);
    }
    return false;
  }
};

#endif // CAMERA_MANAGER_H
