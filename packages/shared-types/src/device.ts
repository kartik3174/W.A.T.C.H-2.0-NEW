export type DeviceStatus = 
  | 'online' 
  | 'offline' 
  | 'connecting' 
  | 'reconnecting' 
  | 'error' 
  | 'unconfigured';

export interface DeviceMetadata {
  firmwareVersion: string;
  hardwareModel: string; // e.g. "AI-Thinker ESP32-CAM"
  cameraSensor: string;  // e.g. "OV2640"
  flashLedPin?: number;
  sdCardMounted?: boolean;
  batteryPercentage?: number;
  location?: {
    latitude: number;
    longitude: number;
    zoneName: string;
  };
}

export interface DeviceCapabilities {
  hasCamera: boolean;
  hasPIR: boolean;
  hasDHT11: boolean;
  hasMicroSD: boolean;
  supportsMjpegStream: boolean;
}

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  ipAddress?: string;
  macAddress?: string;
  status: DeviceStatus;
  lastSeen: string; // ISO 8601
  createdAt: string;
  rssi?: number; // Wi-Fi signal strength in dBm
  streamUrl?: string; // Direct local MJPEG stream or proxy URL
  snapshotUrl?: string;
  metadata: DeviceMetadata;
  capabilities: DeviceCapabilities;
  isDemo?: boolean;
}

export interface DeviceRegistrationPayload {
  deviceId: string;
  deviceName: string;
  ipAddress?: string;
  macAddress?: string;
  firmwareVersion?: string;
  capabilities?: Partial<DeviceCapabilities>;
  metadata?: Partial<DeviceMetadata>;
}

export interface DeviceHeartbeatPayload {
  deviceId: string;
  uptimeSeconds: number;
  rssi?: number;
  freeHeap?: number;
  batteryPercentage?: number;
  temperature?: number;
  humidity?: number;
  status?: DeviceStatus;
}
