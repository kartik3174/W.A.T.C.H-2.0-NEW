import { AIProcessingStatus, DetectedWildlife } from './ai';

export type UploadStatus = 'pending' | 'uploaded' | 'failed' | 'stored_locally' | 'no_image';

export interface MotionEvent {
  eventId: string;             // Unique idempotent event ID (e.g. WATCH-EVT-1698500000-001)
  deviceId: string;
  deviceName: string;
  timestamp: string;          // ISO 8601
  motionDetected: boolean;
  cooldownElapsedMs?: number;
  
  // Sensor context at trigger
  temperatureAtCapture: number | null;
  humidityAtCapture: number | null;
  
  // Image metadata
  imageUrl?: string;          // Firebase storage public/signed URL or local endpoint
  storagePath?: string;       // Firebase storage bucket path
  thumbnailUrl?: string;
  imageResolution?: string;   // e.g. "VGA 640x480"
  fileSizeBytes?: number;
  uploadStatus: UploadStatus;
  
  // AI Inference
  aiStatus: AIProcessingStatus;
  detections: DetectedWildlife[];
  aiModel?: string;
  inferenceTimeMs?: number;
  
  // Local hardware details
  sdCardSaved?: boolean;
  isDemo?: boolean;
}

export interface MotionEventPayload {
  eventId: string;
  deviceId: string;
  timestamp?: string;
  motionDetected: boolean;
  temperature?: number | null;
  humidity?: number | null;
  imageBase64?: string;
  sdCardSaved?: boolean;
}
