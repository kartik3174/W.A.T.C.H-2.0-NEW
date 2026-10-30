#ifndef SENSOR_MANAGER_H
#define SENSOR_MANAGER_H

#include <Arduino.h>
#include <DHT.h>

struct SensorData {
  float temperature;
  float humidity;
  bool isValid;
  unsigned long lastReadTime;
  const char* errorMsg;
};

class SensorManager {
private:
  DHT* _dht;
  uint8_t _pin;
  uint8_t _type;
  unsigned long _lastSampleMs;
  unsigned long _sampleIntervalMs;
  SensorData _currentData;

public:
  SensorManager(uint8_t pin = 14, uint8_t type = DHT11, unsigned long sampleInterval = 10000)
    : _pin(pin), _type(type), _sampleIntervalMs(sampleInterval), _lastSampleMs(0) {
    _dht = new DHT(_pin, _type);
    _currentData.temperature = NAN;
    _currentData.humidity = NAN;
    _currentData.isValid = false;
    _currentData.lastReadTime = 0;
    _currentData.errorMsg = "Not read yet";
  }

  ~SensorManager() {
    delete _dht;
  }

  void begin() {
    _dht->begin();
    Serial.printf("[Sensor] DHT11 initialized on GPIO %d\n", _pin);
    // Initial read
    readNow();
  }

  bool update() {
    unsigned long now = millis();
    if (now - _lastSampleMs >= _sampleIntervalMs || _lastSampleMs == 0) {
      _lastSampleMs = now;
      return readNow();
    }
    return false;
  }

  bool readNow() {
    float h = _dht->readHumidity();
    float t = _dht->readTemperature();

    // Check if any reads failed (NaN check)
    if (isnan(h) || isnan(t)) {
      _currentData.isValid = false;
      _currentData.errorMsg = "DHT read error: returned NaN";
      Serial.println(F("[Sensor] Warning: Failed to read from DHT11 sensor!"));
      return false;
    }

    // DHT11 physical limits sanity check (0-50 C, 20-90% RH)
    if (t < -20.0 || t > 80.0 || h < 0.0 || h > 100.0) {
      _currentData.isValid = false;
      _currentData.errorMsg = "DHT reading outside realistic boundaries";
      return false;
    }

    _currentData.temperature = t;
    _currentData.humidity = h;
    _currentData.isValid = true;
    _currentData.lastReadTime = millis();
    _currentData.errorMsg = nullptr;

    Serial.printf("[Sensor] DHT11: Temp = %.1f C, Humidity = %.1f %%\n", t, h);
    return true;
  }

  SensorData getData() const {
    return _currentData;
  }

  float getTemperature() const {
    return _currentData.isValid ? _currentData.temperature : NAN;
  }

  float getHumidity() const {
    return _currentData.isValid ? _currentData.humidity : NAN;
  }

  bool isValid() const {
    return _currentData.isValid;
  }
};

#endif // SENSOR_MANAGER_H
