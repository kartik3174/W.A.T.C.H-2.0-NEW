export interface DHT11Reading {
  id?: string;
  deviceId: string;
  temperature: number | null; // Celsius; null if sensor read failed
  humidity: number | null;    // % relative humidity; null if failed
  isValid: boolean;           // False if sensor returned NaN/timeout
  errorMessage?: string;
  timestamp: string;          // ISO 8601
  isDemo?: boolean;
}

export interface SensorThresholds {
  tempMin: number;
  tempMax: number;
  humidityMin: number;
  humidityMax: number;
}

export interface SensorHistoryPoint {
  timestamp: string;
  temperature: number | null;
  humidity: number | null;
  deviceId?: string;
  isDemo?: boolean;
}

export interface SensorIngestPayload {
  deviceId: string;
  temperature?: number;
  humidity?: number;
  isValid: boolean;
  timestamp?: string;
}
