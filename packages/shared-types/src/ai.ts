export type AIProcessingStatus = 
  | 'pending' 
  | 'processing' 
  | 'completed' 
  | 'failed' 
  | 'not_configured'
  | 'no_image';

export interface BoundingBox {
  x1: number; // normalized (0 to 1) or pixel
  y1: number;
  x2: number;
  y2: number;
}

export interface DetectedWildlife {
  label: string;       // e.g., "deer", "bird", "bear", "fox", "person"
  confidence: number;  // 0.0 - 1.0
  box?: BoundingBox;
  category?: 'wildlife' | 'domestic' | 'human' | 'vehicle' | 'unknown';
}

export interface AIDetectionResult {
  eventId: string;
  status: AIProcessingStatus;
  modelUsed: string;   // e.g. "yolov8n-wildlife" or "yolov8n-coco-fallback"
  inferenceTimeMs: number;
  detections: DetectedWildlife[];
  processedAt: string;
  rawResponse?: Record<string, unknown>;
  errorMessage?: string;
}
