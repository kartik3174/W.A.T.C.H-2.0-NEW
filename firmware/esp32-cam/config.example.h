#ifndef CONFIG_H
#define CONFIG_H

// =========================================================================
// W.A.T.C.H. (Wildlife AI Tracking & Conservation Hub)
// ESP32-CAM Configuration Template
// Copy this file to 'config.h' and fill in your network & device parameters.
// =========================================================================

// --- Device Identification ---
#define DEVICE_ID             "WATCH-CAM-001"
#define DEVICE_NAME           "WATCH-CAM-001"
#define DEVICE_MODEL          "AI-Thinker ESP32-CAM"
#define CAMERA_SENSOR_NAME    "OV2640"
#define FIRMWARE_VERSION      "1.0.0"

// --- Wi-Fi Credentials ---
#define WIFI_SSID             "YOUR_WIFI_SSID"
#define WIFI_PASSWORD         "YOUR_WIFI_PASSWORD"
#define WIFI_CONNECT_TIMEOUT  20000 // ms

// --- Communication Transport Mode ---
// 0 = WIFI_MODE, 1 = USB_SERIAL_MODE, 2 = HYBRID_MODE (USB preferred, Wi-Fi fallback)
#define COMM_MODE_WIFI        0
#define COMM_MODE_USB_SERIAL  1
#define COMM_MODE_HYBRID      2
#define COMM_MODE             COMM_MODE_HYBRID
#define SERIAL_BAUD_RATE      115200

// --- Static IP Configuration (Optional - set to false for DHCP) ---
#define USE_STATIC_IP         false
#define STATIC_IP             192, 168, 1, 150
#define STATIC_GATEWAY        192, 168, 1, 1
#define STATIC_SUBNET         255, 255, 255, 0
#define STATIC_DNS            8, 8, 8, 8

// --- Backend API Configuration ---
// Point to your W.A.T.C.H web application API endpoint
// For local testing: "http://192.168.1.100:3000" (your development machine IP)
// For production: "https://your-watch-deployment.vercel.app"
#define BACKEND_BASE_URL      "http://192.168.1.100:3000"
#define API_DEVICE_TOKEN      "YOUR_SECURE_DEVICE_TOKEN_FROM_SERVER_ENV"

// --- Timing & Intervals (milliseconds) ---
#define HEARTBEAT_INTERVAL_MS 30000 // Send heartbeat every 30s
#define SENSOR_SAMPLE_RATE_MS 10000 // Sample DHT11 every 10s
#define MOTION_COOLDOWN_MS    5000  // Minimum cooldown between PIR captures
#define MOTION_DEBOUNCE_MS    300   // Motion trigger debounce

// --- Hardware Pin Definitions for AI-Thinker ESP32-CAM ---
// External Sensors:
#define PIR_MOTION_PIN        13    // HC-SR501 OUT connected to GPIO 13
#define DHT_SENSOR_PIN        14    // DHT11 Data connected to GPIO 14
#define DHT_SENSOR_TYPE       DHT11 // Type DHT11 (or DHT22)

// Onboard Indicators & Alarm:
#define ONBOARD_LED_PIN       33    // Built-in small red LED (Active LOW)
#define FLASH_LIGHT_PIN       4     // Onboard bright flash LED (Active HIGH)
#define ENABLE_FLASH_ON_CAPTURE false // Set true if nighttime flash is needed

// CRITICAL HARDWARE PRECAUTION:
// NEVER use GPIO 12 for buzzer/pull-ups! GPIO 12 is a strapping pin (MTDI).
// If pulled HIGH during boot, internal flash regulator switches to 1.8V, bricking boot.
// GPIO 2 has an internal pull-down and is safe on AI-Thinker header pin 4.
#define BUZZER_PIN            2     // Piezo Buzzer connected to GPIO 2 (Active HIGH)
#define ENABLE_BUZZER_ON_DETECT true // Buzzer turns ON when intruder detected, and turns OFF when image is captured

// MicroSD Card Support:
// Note: When SD card is enabled in 1-bit mode, GPIO 14 and 13 can be freed
// or reconfigured. Leave disabled by default unless local SD logging is needed.
#define ENABLE_SD_STORAGE     false
#define SD_CARD_PIN_CS        13

// Camera OV2640 Pin Definition for AI-Thinker
#define PWDN_GPIO_NUM     -1
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

// Camera Frame Configuration:
// Options: FRAMESIZE_QVGA (320x240), FRAMESIZE_VGA (640x480), FRAMESIZE_SVGA (800x600), FRAMESIZE_XGA (1024x768)
#define STREAM_FRAME_SIZE     FRAMESIZE_VGA
#define CAPTURE_FRAME_SIZE    FRAMESIZE_SVGA
#define JPEG_QUALITY_STREAM   12 // 10-63, lower means higher quality
#define JPEG_QUALITY_CAPTURE  8  // High quality for AI detection inference

#endif // CONFIG_H
