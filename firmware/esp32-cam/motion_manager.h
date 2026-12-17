#ifndef MOTION_MANAGER_H
#define MOTION_MANAGER_H

#include <Arduino.h>

typedef void (*MotionTriggerCallback)(const char* eventId);

class MotionManager {
private:
  uint8_t _pirPin;
  unsigned long _cooldownMs;
  unsigned long _debounceMs;
  unsigned long _lastTriggerTime;
  unsigned long _lastStateChangeTime;
  bool _lastPinState;
  bool _isMotionActive;
  uint32_t _eventCounter;
  const char* _deviceId;
  MotionTriggerCallback _callback;

public:
  MotionManager(uint8_t pirPin, const char* deviceId, unsigned long cooldownMs = 5000, unsigned long debounceMs = 300)
    : _pirPin(pirPin),
      _cooldownMs(cooldownMs),
      _debounceMs(debounceMs),
      _lastTriggerTime(0),
      _lastStateChangeTime(0),
      _lastPinState(LOW),
      _isMotionActive(false),
      _eventCounter(0),
      _deviceId(deviceId),
      _callback(nullptr) {}

  void begin() {
    pinMode(_pirPin, INPUT);
    Serial.printf("[Motion] PIR sensor configured on GPIO %d\n", _pirPin);
  }

  void onMotionTriggered(MotionTriggerCallback cb) {
    _callback = cb;
  }

  bool update() {
    bool rawPin = (digitalRead(_pirPin) == HIGH);
    unsigned long now = millis();

    // Check for raw pin state change for debouncing
    if (rawPin != _lastPinState) {
      _lastPinState = rawPin;
      _lastStateChangeTime = now;
    }

    // Debounce verified state
    if ((now - _lastStateChangeTime) > _debounceMs) {
      if (rawPin && !_isMotionActive) {
        // High reading confirmed
        if ((now - _lastTriggerTime) > _cooldownMs || _lastTriggerTime == 0) {
          _isMotionActive = true;
          _lastTriggerTime = now;
          _eventCounter++;

          char eventIdBuffer[64];
          snprintf(eventIdBuffer, sizeof(eventIdBuffer), "%s-EVT-%lu-%03u", 
                   _deviceId, (unsigned long)(now / 1000), (unsigned int)(_eventCounter % 1000));

          Serial.printf("[Motion] Motion DETECTED! Event: %s\n", eventIdBuffer);

          if (_callback != nullptr) {
            _callback(eventIdBuffer);
          }
          return true;
        }
      } else if (!rawPin && _isMotionActive) {
        // Motion cleared
        _isMotionActive = false;
        Serial.println(F("[Motion] Sensor reset: Area clear."));
      }
    }

    return false;
  }

  bool isMotionActive() const {
    return _isMotionActive;
  }

  unsigned long getLastTriggerTime() const {
    return _lastTriggerTime;
  }

  uint32_t getEventCount() const {
    return _eventCounter;
  }

  bool setCooldown(unsigned long ms) {
    if (ms < 1000 || ms > 120000) return false;
    _cooldownMs = ms;
    Serial.printf("[Motion] PIR cooldown updated to %lu ms\n", _cooldownMs);
    return true;
  }

  unsigned long getCooldown() const {
    return _cooldownMs;
  }

  bool setDebounce(unsigned long ms) {
    if (ms < 50 || ms > 5000) return false;
    _debounceMs = ms;
    Serial.printf("[Motion] PIR debounce updated to %lu ms\n", _debounceMs);
    return true;
  }

  unsigned long getDebounce() const {
    return _debounceMs;
  }
};

#endif // MOTION_MANAGER_H
