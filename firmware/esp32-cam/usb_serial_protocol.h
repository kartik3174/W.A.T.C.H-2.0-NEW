#ifndef USB_SERIAL_PROTOCOL_H
#define USB_SERIAL_PROTOCOL_H

#include <Arduino.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

// =========================================================================
// W.A.T.C.H. v2.0 — Binary USB Serial Framing Protocol (UART0 @ 115200)
//
// Frame layout (all multi-byte integers are Little-Endian):
//   [0]      0xAA                    Sync byte 0
//   [1]      0x55                    Sync byte 1
//   [2]      version   (uint8_t)     Protocol version (0x01)
//   [3]      msgType   (uint8_t)     Message type enum
//   [4..7]   seq       (uint32_t)    Sequence number
//   [8..9]   length    (uint16_t)    Payload byte length (<= USB_MAX_PAYLOAD_SIZE)
//   [10..N]  payload   (uint8_t[])   JSON metadata or binary chunk payload
//   [N+1..2] crc16     (uint16_t)    CRC16-CCITT over [version .. payload_end]
// =========================================================================

class UsbSerialProtocol {
public:
  static constexpr uint8_t SYNC_BYTE_0 = 0xAA;
  static constexpr uint8_t SYNC_BYTE_1 = 0x55;
  static constexpr uint8_t PROTOCOL_VERSION = 0x01;
  static constexpr size_t HEADER_DATA_LEN = 8; // version(1) + type(1) + seq(4) + len(2)
  static constexpr size_t USB_MAX_PAYLOAD_SIZE = 1024;
  static constexpr size_t USB_JPEG_CHUNK_SIZE = 768;
  static constexpr uint32_t HOST_TIMEOUT_MS = 45000;
  static constexpr uint32_t ACK_TIMEOUT_MS = 600;
  static constexpr int MAX_CHUNK_RETRIES = 2;

  enum MessageType : uint8_t {
    MSG_DEVICE_INFO     = 0x01,
    MSG_DEVICE_STATUS   = 0x02,
    MSG_SENSOR_DATA     = 0x03,
    MSG_HEARTBEAT       = 0x04,
    MSG_MOTION_EVENT    = 0x05,
    MSG_CAMERA_SNAPSHOT = 0x06,
    MSG_CAMERA_FRAME    = 0x07,
    MSG_ACK             = 0x08,
    MSG_ERROR           = 0x09,
    MSG_COMMAND         = 0x0A
  };

  typedef void (*CommandCallback)(const char* jsonPayload, uint32_t seq);

private:
  enum RxState : uint8_t {
    WAIT_SYNC0,
    WAIT_SYNC1,
    WAIT_VERSION,
    WAIT_TYPE,
    WAIT_SEQ,
    WAIT_LEN,
    WAIT_PAYLOAD,
    WAIT_CRC
  };

  Stream* _serial;
  const char* _deviceId;
  SemaphoreHandle_t _txMutex;
  CommandCallback _cmdCallback;

  uint32_t _txSeq;
  bool _hostConnected;
  unsigned long _lastHostActivityMs;

  // Last received ACK tracking
  bool _hasLastAck;
  uint32_t _lastAckSeq;
  uint8_t _lastAckStatus;

  // Bounded RX parser state
  RxState _rxState;
  uint8_t _rxHdr[HEADER_DATA_LEN];
  size_t _rxHdrIdx;
  uint16_t _rxExpectedLen;
  uint8_t _rxPayload[USB_MAX_PAYLOAD_SIZE + 1];
  size_t _rxPayloadIdx;
  uint8_t _rxCrcBuf[2];
  size_t _rxCrcIdx;

  static void writeU16LE(uint8_t* dst, uint16_t val) {
    dst[0] = static_cast<uint8_t>(val & 0xFF);
    dst[1] = static_cast<uint8_t>((val >> 8) & 0xFF);
  }

  static void writeU32LE(uint8_t* dst, uint32_t val) {
    dst[0] = static_cast<uint8_t>(val & 0xFF);
    dst[1] = static_cast<uint8_t>((val >> 8) & 0xFF);
    dst[2] = static_cast<uint8_t>((val >> 16) & 0xFF);
    dst[3] = static_cast<uint8_t>((val >> 24) & 0xFF);
  }

  static uint16_t readU16LE(const uint8_t* src) {
    return static_cast<uint16_t>(src[0]) | (static_cast<uint16_t>(src[1]) << 8);
  }

  static uint32_t readU32LE(const uint8_t* src) {
    return static_cast<uint32_t>(src[0]) |
           (static_cast<uint32_t>(src[1]) << 8) |
           (static_cast<uint32_t>(src[2]) << 16) |
           (static_cast<uint32_t>(src[3]) << 24);
  }

  void resetParser() {
    _rxState = WAIT_SYNC0;
    _rxHdrIdx = 0;
    _rxExpectedLen = 0;
    _rxPayloadIdx = 0;
    _rxCrcIdx = 0;
  }

  void processIncomingByte(uint8_t b) {
    switch (_rxState) {
      case WAIT_SYNC0:
        if (b == SYNC_BYTE_0) _rxState = WAIT_SYNC1;
        break;

      case WAIT_SYNC1:
        if (b == SYNC_BYTE_1) {
          _rxHdrIdx = 0;
          _rxState = WAIT_VERSION;
        } else if (b != SYNC_BYTE_0) {
          resetParser();
        }
        break;

      case WAIT_VERSION:
        if (b == PROTOCOL_VERSION) {
          _rxHdr[0] = b;
          _rxHdrIdx = 1;
          _rxState = WAIT_TYPE;
        } else {
          resetParser();
        }
        break;

      case WAIT_TYPE:
        _rxHdr[1] = b;
        _rxHdrIdx = 2;
        _rxState = WAIT_SEQ;
        break;

      case WAIT_SEQ:
        _rxHdr[_rxHdrIdx++] = b;
        if (_rxHdrIdx >= 6) _rxState = WAIT_LEN;
        break;

      case WAIT_LEN:
        _rxHdr[_rxHdrIdx++] = b;
        if (_rxHdrIdx >= HEADER_DATA_LEN) {
          _rxExpectedLen = readU16LE(&_rxHdr[6]);
          if (_rxExpectedLen > USB_MAX_PAYLOAD_SIZE) {
            resetParser();
          } else if (_rxExpectedLen == 0) {
            _rxPayloadIdx = 0;
            _rxCrcIdx = 0;
            _rxState = WAIT_CRC;
          } else {
            _rxPayloadIdx = 0;
            _rxState = WAIT_PAYLOAD;
          }
        }
        break;

      case WAIT_PAYLOAD:
        _rxPayload[_rxPayloadIdx++] = b;
        if (_rxPayloadIdx >= _rxExpectedLen) {
          _rxCrcIdx = 0;
          _rxState = WAIT_CRC;
        }
        break;

      case WAIT_CRC:
        _rxCrcBuf[_rxCrcIdx++] = b;
        if (_rxCrcIdx >= 2) {
          uint16_t rxCrc = readU16LE(_rxCrcBuf);
          uint16_t calc = crc16Step(0xFFFF, _rxHdr, HEADER_DATA_LEN);
          calc = crc16Step(calc, _rxPayload, _rxExpectedLen);

          if (rxCrc == calc) {
            uint8_t msgType = _rxHdr[1];
            uint32_t seq = readU32LE(&_rxHdr[2]);
            _rxPayload[_rxExpectedLen] = '\0';
            handleVerifiedFrame(msgType, seq, _rxPayload, _rxExpectedLen);
          }
          resetParser();
        }
        break;
    }
  }

  void handleVerifiedFrame(uint8_t msgType, uint32_t seq, const uint8_t* payload, uint16_t len) {
    _hostConnected = true;
    _lastHostActivityMs = millis();

    if (msgType == MSG_ACK && len >= 6) {
      _lastAckSeq = readU32LE(payload);
      _lastAckStatus = payload[5];
      _hasLastAck = true;
      return;
    }

    if (msgType == MSG_COMMAND) {
      if (_cmdCallback != nullptr) {
        _cmdCallback(reinterpret_cast<const char*>(payload), seq);
      } else {
        sendAck(seq, msgType, 0);
      }
    }
  }

public:
  UsbSerialProtocol(Stream* serialPort, const char* deviceId)
    : _serial(serialPort),
      _deviceId(deviceId),
      _txMutex(nullptr),
      _cmdCallback(nullptr),
      _txSeq(1),
      _hostConnected(false),
      _lastHostActivityMs(0),
      _hasLastAck(false),
      _lastAckSeq(0),
      _lastAckStatus(0),
      _rxState(WAIT_SYNC0),
      _rxHdrIdx(0),
      _rxExpectedLen(0),
      _rxPayloadIdx(0),
      _rxCrcIdx(0) {}

  void begin() {
    if (_txMutex == nullptr) {
      _txMutex = xSemaphoreCreateMutex();
    }
    resetParser();
  }

  void onCommand(CommandCallback cb) {
    _cmdCallback = cb;
  }

  static uint16_t crc16Step(uint16_t crc, const uint8_t* data, size_t len) {
    for (size_t i = 0; i < len; i++) {
      crc ^= static_cast<uint16_t>(data[i]) << 8;
      for (int bit = 0; bit < 8; bit++) {
        if (crc & 0x8000) {
          crc = (crc << 1) ^ 0x1021;
        } else {
          crc <<= 1;
        }
      }
    }
    return crc;
  }

  void pumpIncoming() {
    if (_serial == nullptr) return;
    int budget = 512;
    while (_serial->available() > 0 && budget-- > 0) {
      int ch = _serial->read();
      if (ch < 0) break;
      processIncomingByte(static_cast<uint8_t>(ch));
    }

    if (_hostConnected && (millis() - _lastHostActivityMs > HOST_TIMEOUT_MS)) {
      _hostConnected = false;
    }
  }

  bool isHostConnected() {
    pumpIncoming();
    return _hostConnected;
  }

  uint32_t nextSeq() {
    return _txSeq++;
  }

  bool sendFrame(MessageType type, const uint8_t* payload, uint16_t len, uint32_t explicitSeq = 0) {
    if (_serial == nullptr || len > USB_MAX_PAYLOAD_SIZE) return false;

    uint32_t seq = (explicitSeq != 0) ? explicitSeq : nextSeq();
    uint8_t prefix[10];
    prefix[0] = SYNC_BYTE_0;
    prefix[1] = SYNC_BYTE_1;
    prefix[2] = PROTOCOL_VERSION;
    prefix[3] = static_cast<uint8_t>(type);
    writeU32LE(&prefix[4], seq);
    writeU16LE(&prefix[8], len);

    uint16_t crc = crc16Step(0xFFFF, &prefix[2], HEADER_DATA_LEN);
    if (len > 0 && payload != nullptr) {
      crc = crc16Step(crc, payload, len);
    }

    uint8_t trailer[2];
    writeU16LE(trailer, crc);

    if (_txMutex != nullptr) {
      xSemaphoreTake(_txMutex, pdMS_TO_TICKS(500));
    }

    size_t written = _serial->write(prefix, sizeof(prefix));
    if (len > 0 && payload != nullptr) {
      written += _serial->write(payload, len);
    }
    written += _serial->write(trailer, sizeof(trailer));
    _serial->flush();

    if (_txMutex != nullptr) {
      xSemaphoreGive(_txMutex);
    }

    return written == (sizeof(prefix) + len + sizeof(trailer));
  }

  bool sendJsonFrame(MessageType type, const char* jsonStr, uint32_t explicitSeq = 0) {
    if (jsonStr == nullptr) return false;
    size_t len = strlen(jsonStr);
    if (len > USB_MAX_PAYLOAD_SIZE) return false;
    return sendFrame(type, reinterpret_cast<const uint8_t*>(jsonStr), static_cast<uint16_t>(len), explicitSeq);
  }

  bool sendAck(uint32_t ackedSeq, uint8_t ackedType, uint8_t status = 0) {
    uint8_t payload[6];
    writeU32LE(&payload[0], ackedSeq);
    payload[4] = ackedType;
    payload[5] = status;
    return sendFrame(MSG_ACK, payload, sizeof(payload));
  }

  bool sendCommandAck(uint32_t ackedSeq, const char* cmd, const char* message) {
    uint8_t payload[320];
    writeU32LE(&payload[0], ackedSeq);
    payload[4] = MSG_COMMAND;
    payload[5] = 0;

    int jsonLen = snprintf(
      reinterpret_cast<char*>(&payload[6]),
      sizeof(payload) - 6,
      "{\"deviceId\":\"%s\",\"seq\":%lu,\"cmd\":\"%s\",\"status\":\"ack\",\"message\":\"%s\"}",
      _deviceId,
      static_cast<unsigned long>(ackedSeq),
      cmd != nullptr ? cmd : "UNKNOWN",
      message != nullptr ? message : "OK"
    );

    if (jsonLen < 0) {
      return sendAck(ackedSeq, MSG_COMMAND, 0);
    }
    size_t totalLen = 6 + static_cast<size_t>(jsonLen);
    if (totalLen > USB_MAX_PAYLOAD_SIZE) totalLen = 6;
    return sendFrame(MSG_ACK, payload, static_cast<uint16_t>(totalLen));
  }

  bool sendError(uint16_t errorCode, const char* message) {
    return sendCommandError(0, errorCode, "", message);
  }

  bool sendCommandError(uint32_t relatedSeq, uint16_t errorCode, const char* cmd, const char* message) {
    char buf[320];
    snprintf(
      buf,
      sizeof(buf),
      "{\"deviceId\":\"%s\",\"seq\":%lu,\"cmd\":\"%s\",\"code\":%u,\"message\":\"%s\"}",
      _deviceId,
      static_cast<unsigned long>(relatedSeq),
      cmd != nullptr ? cmd : "",
      static_cast<unsigned>(errorCode),
      message != nullptr ? message : "Unknown error"
    );
    return sendJsonFrame(MSG_ERROR, buf);
  }

  bool waitForAck(uint32_t expectedSeq, uint32_t timeoutMs = ACK_TIMEOUT_MS) {
    unsigned long start = millis();
    while (millis() - start < timeoutMs) {
      pumpIncoming();
      if (_hasLastAck && _lastAckSeq == expectedSeq) {
        _hasLastAck = false;
        return _lastAckStatus == 0;
      }
      delay(2);
    }
    return false;
  }

  bool sendReliableFrame(MessageType type, const uint8_t* payload, uint16_t len) {
    uint32_t seq = nextSeq();
    for (int attempt = 0; attempt <= MAX_CHUNK_RETRIES; attempt++) {
      _hasLastAck = false;
      if (!sendFrame(type, payload, len, seq)) {
        return false;
      }
      if (!_hostConnected) {
        // Still allow best-effort delivery if host has not yet answered HELLO
        pumpIncoming();
        return true;
      }
      if (waitForAck(seq, ACK_TIMEOUT_MS)) {
        return true;
      }
    }
    return false;
  }

  bool sendDeviceInfo(const char* model, const char* sensorModel, const char* fwVersion, uint8_t commMode) {
    char buf[256];
    snprintf(
      buf,
      sizeof(buf),
      "{\"deviceId\":\"%s\",\"model\":\"%s\",\"sensor\":\"%s\",\"firmwareVersion\":\"%s\",\"commMode\":%u}",
      _deviceId,
      model != nullptr ? model : "AI-Thinker ESP32-CAM",
      sensorModel != nullptr ? sensorModel : "OV3660",
      fwVersion != nullptr ? fwVersion : "1.0.0",
      static_cast<unsigned>(commMode)
    );
    return sendJsonFrame(MSG_DEVICE_INFO, buf);
  }

  bool sendDeviceStatus(
    bool cameraReady,
    bool wifiUp,
    const char* ipAddr,
    int32_t rssi,
    uint32_t uptimeSec,
    uint32_t freeHeap,
    const char* configJson = nullptr
  ) {
    char buf[640];
    if (configJson != nullptr && strlen(configJson) > 0) {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"cameraInitialized\":%s,\"wifiConnected\":%s,\"ipAddress\":\"%s\",\"rssi\":%ld,\"uptimeSeconds\":%lu,\"freeHeap\":%lu,\"transport\":\"USB\",\"config\":%s}",
        _deviceId,
        cameraReady ? "true" : "false",
        wifiUp ? "true" : "false",
        ipAddr != nullptr ? ipAddr : "0.0.0.0",
        static_cast<long>(rssi),
        static_cast<unsigned long>(uptimeSec),
        static_cast<unsigned long>(freeHeap),
        configJson
      );
    } else {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"cameraInitialized\":%s,\"wifiConnected\":%s,\"ipAddress\":\"%s\",\"rssi\":%ld,\"uptimeSeconds\":%lu,\"freeHeap\":%lu,\"transport\":\"USB\"}",
        _deviceId,
        cameraReady ? "true" : "false",
        wifiUp ? "true" : "false",
        ipAddr != nullptr ? ipAddr : "0.0.0.0",
        static_cast<long>(rssi),
        static_cast<unsigned long>(uptimeSec),
        static_cast<unsigned long>(freeHeap)
      );
    }
    return sendJsonFrame(MSG_DEVICE_STATUS, buf);
  }

  bool sendSensorData(float temp, float hum, bool isValid, uint32_t uptimeSec) {
    char buf[224];
    if (!isValid || isnan(temp) || isnan(hum)) {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"temperature\":null,\"humidity\":null,\"isValid\":false,\"uptimeSeconds\":%lu}",
        _deviceId,
        static_cast<unsigned long>(uptimeSec)
      );
    } else {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"temperature\":%.1f,\"humidity\":%.1f,\"isValid\":true,\"uptimeSeconds\":%lu}",
        _deviceId,
        temp,
        hum,
        static_cast<unsigned long>(uptimeSec)
      );
    }
    return sendJsonFrame(MSG_SENSOR_DATA, buf);
  }

  bool sendHeartbeat(uint32_t uptimeSec, int32_t rssi, uint32_t freeHeap, float temp, float hum, bool sensorValid) {
    char buf[288];
    if (sensorValid && !isnan(temp) && !isnan(hum)) {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"uptimeSeconds\":%lu,\"rssi\":%ld,\"freeHeap\":%lu,\"temperature\":%.1f,\"humidity\":%.1f,\"sensorValid\":true,\"transport\":\"USB\"}",
        _deviceId,
        static_cast<unsigned long>(uptimeSec),
        static_cast<long>(rssi),
        static_cast<unsigned long>(freeHeap),
        temp,
        hum
      );
    } else {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"uptimeSeconds\":%lu,\"rssi\":%ld,\"freeHeap\":%lu,\"sensorValid\":false,\"transport\":\"USB\"}",
        _deviceId,
        static_cast<unsigned long>(uptimeSec),
        static_cast<long>(rssi),
        static_cast<unsigned long>(freeHeap)
      );
    }
    return sendJsonFrame(MSG_HEARTBEAT, buf);
  }

  bool sendMotionEvent(const char* eventId, const char* imageId, float temp, float hum, uint32_t uptimeSec) {
    char buf[320];
    if (!isnan(temp) && !isnan(hum)) {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"eventId\":\"%s\",\"imageId\":\"%s\",\"motionDetected\":true,\"temperature\":%.1f,\"humidity\":%.1f,\"uptimeSeconds\":%lu,\"transport\":\"USB\"}",
        _deviceId,
        eventId != nullptr ? eventId : "",
        imageId != nullptr ? imageId : "",
        temp,
        hum,
        static_cast<unsigned long>(uptimeSec)
      );
    } else {
      snprintf(
        buf,
        sizeof(buf),
        "{\"deviceId\":\"%s\",\"eventId\":\"%s\",\"imageId\":\"%s\",\"motionDetected\":true,\"uptimeSeconds\":%lu,\"transport\":\"USB\"}",
        _deviceId,
        eventId != nullptr ? eventId : "",
        imageId != nullptr ? imageId : "",
        static_cast<unsigned long>(uptimeSec)
      );
    }
    return sendReliableFrame(MSG_MOTION_EVENT, reinterpret_cast<const uint8_t*>(buf), static_cast<uint16_t>(strlen(buf)));
  }

  // Transfers image metadata (MSG_CAMERA_SNAPSHOT) followed by bounded binary
  // JPEG chunks (MSG_CAMERA_FRAME) with per-chunk CRC16 & ACK/retransmission.
  bool sendJpegSnapshot(
    const char* imageId,
    const char* eventId,
    const uint8_t* jpegBuf,
    size_t jpegLen,
    uint16_t width,
    uint16_t height,
    bool isMotionSnapshot
  ) {
    if (imageId == nullptr || jpegBuf == nullptr || jpegLen == 0) {
      return false;
    }

    size_t idLen = strlen(imageId);
    if (idLen == 0 || idLen > 48) {
      return false;
    }

    uint16_t totalChunks = static_cast<uint16_t>((jpegLen + USB_JPEG_CHUNK_SIZE - 1) / USB_JPEG_CHUNK_SIZE);
    uint16_t imageCrc = crc16Step(0xFFFF, jpegBuf, jpegLen);

    // 1. Metadata frame before image bytes
    char meta[320];
    snprintf(
      meta,
      sizeof(meta),
      "{\"deviceId\":\"%s\",\"imageId\":\"%s\",\"eventId\":\"%s\",\"totalBytes\":%lu,\"totalChunks\":%u,\"width\":%u,\"height\":%u,\"crc16\":%u,\"source\":\"%s\"}",
      _deviceId,
      imageId,
      eventId != nullptr ? eventId : "",
      static_cast<unsigned long>(jpegLen),
      static_cast<unsigned>(totalChunks),
      static_cast<unsigned>(width),
      static_cast<unsigned>(height),
      static_cast<unsigned>(imageCrc),
      isMotionSnapshot ? "motion" : "manual"
    );

    if (!sendReliableFrame(MSG_CAMERA_SNAPSHOT, reinterpret_cast<const uint8_t*>(meta), static_cast<uint16_t>(strlen(meta)))) {
      return false;
    }

    // 2. Binary chunks
    uint8_t packet[USB_MAX_PAYLOAD_SIZE];
    for (uint16_t chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
      size_t offset = static_cast<size_t>(chunkIdx) * USB_JPEG_CHUNK_SIZE;
      size_t chunkLen = jpegLen - offset;
      if (chunkLen > USB_JPEG_CHUNK_SIZE) {
        chunkLen = USB_JPEG_CHUNK_SIZE;
      }

      size_t pos = 0;
      packet[pos++] = static_cast<uint8_t>(idLen);
      memcpy(&packet[pos], imageId, idLen);
      pos += idLen;

      writeU16LE(&packet[pos], chunkIdx);          pos += 2;
      writeU16LE(&packet[pos], totalChunks);       pos += 2;
      writeU32LE(&packet[pos], static_cast<uint32_t>(jpegLen)); pos += 4;
      writeU16LE(&packet[pos], width);             pos += 2;
      writeU16LE(&packet[pos], height);            pos += 2;

      uint16_t chunkCrc = crc16Step(0xFFFF, jpegBuf + offset, chunkLen);
      writeU16LE(&packet[pos], chunkCrc);          pos += 2;

      memcpy(&packet[pos], jpegBuf + offset, chunkLen);
      pos += chunkLen;

      if (!sendReliableFrame(MSG_CAMERA_FRAME, packet, static_cast<uint16_t>(pos))) {
        sendError(502, "Chunk delivery failed");
        return false;
      }
    }

    return true;
  }
};

#endif // USB_SERIAL_PROTOCOL_H

