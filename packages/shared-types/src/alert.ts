export type AlertType = 
  | 'motion_detected'
  | 'device_offline'
  | 'device_reconnecting'
  | 'temp_high'
  | 'temp_low'
  | 'humidity_high'
  | 'humidity_low'
  | 'wildlife_detected'
  | 'hardware_error';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface AlertItem {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  message: string;
  deviceId?: string;
  deviceName?: string;
  eventId?: string;
  timestamp: string; // ISO 8601
  read: boolean;
  metadata?: Record<string, unknown>;
  isDemo?: boolean;
}

export interface AlertRule {
  id: string;
  type: AlertType;
  enabled: boolean;
  threshold?: number;
  targetSpecies?: string[];
  severity: AlertSeverity;
}

export const DEFAULT_THRESHOLDS = {
  tempHigh: 35.0,     // °C
  tempLow: 0.0,       // °C
  humidityHigh: 85.0, // % RH
  humidityLow: 20.0,  // % RH
};
