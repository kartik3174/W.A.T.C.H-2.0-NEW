#ifndef SENSOR_MANAGER_H
#define SENSOR_MANAGER_H

#include <Arduino.h>
#include <DHT.h>
#include <math.h>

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
  SensorManager(uint8_t pin = 14, uint8_t type = DHT11,
                unsigned long sampleInterval = 10000)
    : _dht(new DHT(pin, type)),
      _pin(pin),
      _type(type),
      _lastSampleMs(0),
      _sampleIntervalMs(sampleInterval) {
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
    Serial.printf("[Sensor] DHT11 initialized on GPIO %u\n", _pin);
    delay(2000);
    readNow();
    _lastSampleMs = millis();
  }

  bool update() {
    if (millis() - _lastSampleMs < _sampleIntervalMs) return false;
    return readNow();
  }

  bool readNow() {
    _lastSampleMs = millis();

    float humidity = _dht->readHumidity();
    float temperature = _dht->readTemperature();

    if (isnan(humidity) || isnan(temperature)) {
      _currentData.isValid = false;
      _currentData.errorMsg = "DHT11 returned NaN";
      Serial.println(F("[Sensor] Warning: Failed to read from DHT11 sensor!"));
      return false;
    }

    // DHT11 nominal operating range; reject impossible/corrupt values.
    if (temperature < 0.0f || temperature > 50.0f ||
        humidity < 20.0f || humidity > 90.0f) {
      _currentData.isValid = false;
      _currentData.errorMsg = "Reading outside DHT11 nominal range";
      Serial.printf("[Sensor] Rejected reading: %.1f C, %.1f %% RH\n",
                    temperature, humidity);
      return false;
    }

    _currentData.temperature = temperature;
    _currentData.humidity = humidity;
    _currentData.isValid = true;
    _currentData.lastReadTime = millis();
    _currentData.errorMsg = nullptr;

    Serial.printf("[Sensor] DHT11: Temp = %.1f C, Humidity = %.1f %%\n",
                  temperature, humidity);
    return true;
  }

  SensorData getData() const { return _currentData; }
  float getTemperature() const { return _currentData.isValid ? _currentData.temperature : NAN; }
  float getHumidity() const { return _currentData.isValid ? _currentData.humidity : NAN; }
  bool isValid() const { return _currentData.isValid; }

  bool setSampleInterval(unsigned long ms) {
    if (ms < 2000 || ms > 300000) return false;
    _sampleIntervalMs = ms;
    Serial.printf("[Sensor] Sample interval updated to %lu ms\n", _sampleIntervalMs);
    return true;
  }

  unsigned long getSampleInterval() const {
    return _sampleIntervalMs;
  }
};

#endif // SENSOR_MANAGER_H
