import { DHT11Reading, SensorIngestPayload, SensorHistoryPoint } from "@watch/shared-types";
import type { Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getAdminFirestore, isFirebaseConfigured } from "./firebase/admin";
import { DEMO_SENSOR_READINGS } from "./mock-data";
import { isDemoMode, DeviceService } from "./device-service";
import { AlertService } from "./alert-service";

declare global {
  var __watchInMemorySensors: DHT11Reading[] | undefined;
}
const inMemorySensors: DHT11Reading[] =
  globalThis.__watchInMemorySensors ?? (globalThis.__watchInMemorySensors = []);

export interface ValidationResult {
  valid: boolean;
  error?: string;
  sanitizedTemp: number | null;
  sanitizedHumidity: number | null;
}

export function validateDHTReading(temp?: number | null, hum?: number | null, reportedValid = true): ValidationResult {
  if (!reportedValid) {
    return { valid: false, error: "Sensor reported invalid read flag", sanitizedTemp: null, sanitizedHumidity: null };
  }

  if (temp === undefined || temp === null || isNaN(temp)) {
    return { valid: false, error: "Temperature reading is null or NaN", sanitizedTemp: null, sanitizedHumidity: null };
  }

  if (hum === undefined || hum === null || isNaN(hum)) {
    return { valid: false, error: "Humidity reading is null or NaN", sanitizedTemp: null, sanitizedHumidity: null };
  }

  // Realistic environmental limits for DHT11 / DHT22
  if (temp < -40.0 || temp > 80.0) {
    return { valid: false, error: `Temperature ${temp}°C is out of realistic physical range (-40 to 80°C)`, sanitizedTemp: null, sanitizedHumidity: null };
  }

  if (hum < 0.0 || hum > 100.0) {
    return { valid: false, error: `Humidity ${hum}% is out of valid range (0 to 100%)`, sanitizedTemp: null, sanitizedHumidity: null };
  }

  return {
    valid: true,
    sanitizedTemp: Math.round(temp * 10) / 10,
    sanitizedHumidity: Math.round(hum * 10) / 10,
  };
}

export class SensorService {
  static async ingestReading(payload: SensorIngestPayload): Promise<{ reading: DHT11Reading; alertCreated: boolean }> {
    const validation = validateDHTReading(payload.temperature, payload.humidity, payload.isValid);

    const reading: DHT11Reading = {
      id: `sensor-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      deviceId: payload.deviceId,
      temperature: validation.sanitizedTemp,
      humidity: validation.sanitizedHumidity,
      isValid: validation.valid,
      errorMessage: validation.error,
      timestamp: payload.timestamp || new Date().toISOString(),
    };

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("sensorReadings").add(reading);
    } else {
      inMemorySensors.push(reading);
      if (inMemorySensors.length > 500) {
        inMemorySensors.shift(); // Bound memory consumption
      }
    }

    let alertCreated = false;
    if (validation.valid && validation.sanitizedTemp !== null && validation.sanitizedHumidity !== null) {
      alertCreated = await AlertService.checkSensorThresholds(payload.deviceId, validation.sanitizedTemp, validation.sanitizedHumidity);
    }

    return { reading, alertCreated };
  }

  static async getLatestReading(deviceId?: string, options?: { demoOverride?: boolean }): Promise<DHT11Reading | null> {
    const demo = options?.demoOverride ?? isDemoMode();

    // 1. Fetch real reading first from persistence or memory
    let realReading: DHT11Reading | null = null;
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      let query: Query = db.collection("sensorReadings").orderBy("timestamp", "desc");
      if (deviceId) {
        query = db.collection("sensorReadings").where("deviceId", "==", deviceId).orderBy("timestamp", "desc");
      }
      const snap = await query.limit(1).get();
      if (!snap.empty) {
        realReading = snap.docs[0].data() as DHT11Reading;
      }
    } else {
      if (inMemorySensors.length > 0) {
        if (deviceId) {
          const found = [...inMemorySensors].reverse().find((s) => s.deviceId === deviceId);
          if (found) realReading = found;
        } else {
          realReading = inMemorySensors[inMemorySensors.length - 1];
        }
      }
    }

    // In Hardware Mode: if no recent reading is available, probe the live ESP32-CAM node directly if device exists
    if (!demo && (!realReading || Date.now() - new Date(realReading.timestamp).getTime() > 10000)) {
      try {
        const targetId = deviceId || "WATCH-CAM-001";
        const device = await DeviceService.getDeviceById(targetId, false);
        if (device && device.ipAddress) {
          const ip = device.ipAddress;
          const deviceToken = process.env.API_DEVICE_TOKEN?.trim();
          const headers: Record<string, string> = {};
          if (deviceToken) {
            headers["X-Device-Token"] = deviceToken;
          }
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 1500);
          const res = await fetch(`http://${ip}/sensors`, {
            cache: "no-store",
            headers,
            signal: controller.signal,
          });
          clearTimeout(timeout);
          if (res.ok) {
            const live = await res.json();
            if (live && live.isValid !== undefined) {
              const ingested = await SensorService.ingestReading({
                deviceId: targetId,
                temperature: live.temperature,
                humidity: live.humidity,
                isValid: live.isValid,
              });
              realReading = ingested.reading;
            }
          }
        }
      } catch {
        // ESP32 unreachable or offline
      }
    }

    if (realReading) {
      return realReading;
    }

    // In Hardware Mode: return null; do not substitute simulated data
    if (!demo) {
      return null;
    }

    // In Demo Mode: fall back to clearly marked demo reading
    const fallback = deviceId
      ? DEMO_SENSOR_READINGS.find((r) => r.deviceId === deviceId) || DEMO_SENSOR_READINGS[0]
      : DEMO_SENSOR_READINGS[0];
    if (fallback) {
      return { ...fallback, isDemo: true };
    }
    return null;
  }

  static async getHistory(limit = 24, options?: { deviceId?: string; demoOverride?: boolean }): Promise<SensorHistoryPoint[]> {
    const demo = options?.demoOverride ?? isDemoMode();

    let realPoints: SensorHistoryPoint[] = [];
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      let query: Query = db.collection("sensorReadings").orderBy("timestamp", "desc");
      if (options?.deviceId) {
        query = query.where("deviceId", "==", options.deviceId);
      }
      const snap = await query.limit(limit).get();
      realPoints = snap.docs.map((doc: QueryDocumentSnapshot) => {
        const d = doc.data() as DHT11Reading;
        return {
          timestamp: d.timestamp,
          temperature: d.temperature,
          humidity: d.humidity,
          deviceId: d.deviceId,
        };
      });
    } else {
      let filtered = inMemorySensors;
      if (options?.deviceId) {
        filtered = filtered.filter((r) => r.deviceId === options.deviceId);
      }
      realPoints = filtered.slice(-limit).reverse().map((r) => ({
        timestamp: r.timestamp,
        temperature: r.temperature,
        humidity: r.humidity,
        deviceId: r.deviceId,
      }));
    }

    // In Hardware Mode: return ONLY real stored readings
    if (!demo) {
      return realPoints;
    }

    // In Demo Mode: if real points exist, return them; otherwise return clearly labelled demo points
    if (realPoints.length > 0) {
      return realPoints;
    }

    let demoList = DEMO_SENSOR_READINGS.map((r) => ({
      timestamp: r.timestamp,
      temperature: r.temperature,
      humidity: r.humidity,
      deviceId: r.deviceId,
      isDemo: true,
    }));
    if (options?.deviceId) {
      demoList = demoList.filter((r) => r.deviceId === options.deviceId);
    }
    return demoList.slice(0, limit);
  }
}
