#ifndef OFFLINE_QUEUE_H
#define OFFLINE_QUEUE_H

#include <Arduino.h>
#include <string.h>

// =========================================================================
// W.A.T.C.H. v2.0 — PSRAM Offline Ring-Buffer for Connection Drop Resilience
//
// Queues missed SENSOR_DATA and MOTION_EVENT items in chronological order
// when both USB and Wi-Fi are disconnected, and drains them oldest-first
// once either transport reconnects.
// =========================================================================

enum OfflineItemType : uint8_t {
  OFFLINE_SENSOR = 1,
  OFFLINE_MOTION = 2
};

struct OfflineQueueItem {
  OfflineItemType type;
  float temperature;
  float humidity;
  bool sensorValid;
  uint32_t uptimeSec;
  char eventId[48];
  uint8_t* jpegCopy;
  size_t jpegLen;
  uint16_t width;
  uint16_t height;
};

class OfflineRingBuffer {
public:
  static constexpr size_t CAPACITY = 24;

private:
  OfflineQueueItem _items[CAPACITY];
  size_t _head;
  size_t _tail;
  size_t _count;

  static void freeItemMemory(OfflineQueueItem& item) {
    if (item.jpegCopy != nullptr) {
      free(item.jpegCopy);
      item.jpegCopy = nullptr;
    }
    item.jpegLen = 0;
  }

  static uint8_t* allocBufferCopy(const uint8_t* src, size_t len) {
    if (src == nullptr || len == 0) return nullptr;
    uint8_t* buf = nullptr;
    if (psramFound()) {
      buf = static_cast<uint8_t*>(ps_malloc(len));
    }
    if (buf == nullptr) {
      buf = static_cast<uint8_t*>(malloc(len));
    }
    if (buf != nullptr) {
      memcpy(buf, src, len);
    }
    return buf;
  }

public:
  OfflineRingBuffer() : _head(0), _tail(0), _count(0) {
    memset(_items, 0, sizeof(_items));
  }

  ~OfflineRingBuffer() {
    clear();
  }

  size_t count() const { return _count; }
  bool isEmpty() const { return _count == 0; }
  bool isFull() const { return _count >= CAPACITY; }

  void clear() {
    for (size_t i = 0; i < CAPACITY; i++) {
      freeItemMemory(_items[i]);
    }
    _head = 0;
    _tail = 0;
    _count = 0;
  }

  void enqueueSensor(float temp, float hum, bool valid, uint32_t uptimeSec) {
    if (isFull()) {
      freeItemMemory(_items[_head]);
      _head = (_head + 1) % CAPACITY;
      _count--;
    }

    OfflineQueueItem& slot = _items[_tail];
    memset(&slot, 0, sizeof(slot));
    slot.type = OFFLINE_SENSOR;
    slot.temperature = temp;
    slot.humidity = hum;
    slot.sensorValid = valid;
    slot.uptimeSec = uptimeSec;

    _tail = (_tail + 1) % CAPACITY;
    _count++;
  }

  void enqueueMotion(
    const char* eventId,
    float temp,
    float hum,
    uint32_t uptimeSec,
    const uint8_t* jpegBuf,
    size_t jpegLen,
    uint16_t width,
    uint16_t height
  ) {
    if (isFull()) {
      freeItemMemory(_items[_head]);
      _head = (_head + 1) % CAPACITY;
      _count--;
    }

    OfflineQueueItem& slot = _items[_tail];
    memset(&slot, 0, sizeof(slot));
    slot.type = OFFLINE_MOTION;
    slot.temperature = temp;
    slot.humidity = hum;
    slot.sensorValid = true;
    slot.uptimeSec = uptimeSec;
    if (eventId != nullptr) {
      strncpy(slot.eventId, eventId, sizeof(slot.eventId) - 1);
    }
    if (jpegBuf != nullptr && jpegLen > 0) {
      slot.jpegCopy = allocBufferCopy(jpegBuf, jpegLen);
      if (slot.jpegCopy != nullptr) {
        slot.jpegLen = jpegLen;
        slot.width = width;
        slot.height = height;
      }
    }

    _tail = (_tail + 1) % CAPACITY;
    _count++;
  }

  const OfflineQueueItem* peekOldest() const {
    if (_count == 0) return nullptr;
    return &_items[_head];
  }

  void popOldest() {
    if (_count == 0) return;
    freeItemMemory(_items[_head]);
    memset(&_items[_head], 0, sizeof(_items[_head]));
    _head = (_head + 1) % CAPACITY;
    _count--;
  }
};

#endif // OFFLINE_QUEUE_H

