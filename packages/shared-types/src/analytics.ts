export interface DashboardSummary {
  totalDevices: number;
  onlineDevices: number;
  offlineDevices: number;
  motionEventsCount: number;
  wildlifeDetectionsCount: number;
  currentTemperature: number | null;
  currentHumidity: number | null;
  sensorAvailable: boolean;
  activeAlertsCount: number;
  isDemoMode: boolean;
}

export interface SpeciesDistribution {
  species: string;
  count: number;
  avgConfidence: number;
  category: string;
}

export interface DailyEventCount {
  date: string; // YYYY-MM-DD
  events: number;
  wildlifeDetections: number;
}

export interface DeviceUptimeStat {
  deviceId: string;
  deviceName: string;
  uptimeHours: number;
  availabilityPercent: number; // Estimated from heartbeats recorded
  lastHeartbeat: string;
  status: string;
}
