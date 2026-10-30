import { MotionEvent, MotionEventPayload, DetectedWildlife, AIProcessingStatus } from "@watch/shared-types";
import { getAdminFirestore, isFirebaseConfigured } from "./firebase/admin";
import { StorageService } from "./storage-service";
import { DEMO_EVENTS } from "./mock-data";
import { isDemoMode, DeviceService } from "./device-service";
import { AlertService } from "./alert-service";

const inMemoryEvents = new Map<string, MotionEvent>();

export class EventService {
  static async getEvents(options?: {
    deviceId?: string;
    limit?: number;
    hasWildlifeOnly?: boolean;
    demoOverride?: boolean;
  }): Promise<MotionEvent[]> {
    const demo = options?.demoOverride ?? isDemoMode();

    // 1. Fetch real stored events
    let realEvents: MotionEvent[] = [];
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      let query: FirebaseFirestore.Query = db.collection("motionEvents").orderBy("timestamp", "desc");

      if (options?.deviceId) {
        query = query.where("deviceId", "==", options.deviceId);
      }
      if (options?.limit) {
        query = query.limit(options.limit);
      }

      const snap = await query.get();
      realEvents = snap.docs.map((doc) => doc.data() as MotionEvent);
    } else {
      realEvents = Array.from(inMemoryEvents.values()).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      if (options?.deviceId) {
        realEvents = realEvents.filter((e) => e.deviceId === options.deviceId);
      }
    }

    // In Hardware Mode: return ONLY real events; never silently substitute simulated data
    if (!demo) {
      if (options?.hasWildlifeOnly) {
        realEvents = realEvents.filter((e) => e.detections && e.detections.length > 0);
      }
      return realEvents.slice(0, options?.limit || 50);
    }

    // In Demo Mode: include real events and append clearly marked demo events
    let demoList = DEMO_EVENTS.map((e) => ({ ...e, isDemo: true }));
    if (options?.deviceId) {
      demoList = demoList.filter((e) => e.deviceId === options.deviceId);
    }

    const combined = [...realEvents];
    for (const d of demoList) {
      if (!combined.some((c) => c.eventId === d.eventId)) {
        combined.push(d);
      }
    }

    if (options?.hasWildlifeOnly) {
      return combined.filter((e) => e.detections && e.detections.length > 0).slice(0, options?.limit || 50);
    }
    return combined.slice(0, options?.limit || 50);
  }

  static async getEventById(eventId: string, demoOverride?: boolean): Promise<MotionEvent | null> {
    // Check real store first
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      const doc = await db.collection("motionEvents").doc(eventId).get();
      if (doc.exists) {
        return doc.data() as MotionEvent;
      }
    } else {
      const real = inMemoryEvents.get(eventId);
      if (real) return real;
    }

    // Only fallback to demo if demo mode is active
    const demo = demoOverride ?? isDemoMode();
    if (demo) {
      const match = DEMO_EVENTS.find((e) => e.eventId === eventId);
      return match ? { ...match, isDemo: true } : null;
    }

    return null;
  }

  static async ingestMotionEvent(payload: MotionEventPayload): Promise<{
    event: MotionEvent;
    isDuplicate: boolean;
  }> {
    // 1. Idempotency Check: Inspect if this eventId was already received
    const existing = await this.getEventById(payload.eventId, false);
    if (existing) {
      return { event: existing, isDuplicate: true };
    }

    const device = await DeviceService.getDeviceById(payload.deviceId, false);
    const deviceName = device ? device.deviceName : payload.deviceId;
    const nowIso = payload.timestamp || new Date().toISOString();

    // 2. Base event construction
    const newEvent: MotionEvent = {
      eventId: payload.eventId,
      deviceId: payload.deviceId,
      deviceName,
      timestamp: nowIso,
      motionDetected: payload.motionDetected ?? true,
      temperatureAtCapture: payload.temperature ?? null,
      humidityAtCapture: payload.humidity ?? null,
      uploadStatus: "uploaded",
      aiStatus: "pending",
      detections: [],
      sdCardSaved: payload.sdCardSaved ?? false,
      isDemo: false,
    };

    // 3. Image storage upload if base64 data provided
    if (payload.imageBase64) {
      try {
        const buffer = Buffer.from(payload.imageBase64, "base64");
        const stored = await StorageService.saveImage(
          buffer,
          payload.deviceId,
          payload.eventId,
          "image/jpeg"
        );
        newEvent.storagePath = stored.storagePath;
        newEvent.imageUrl = stored.imageUrl;
        newEvent.uploadStatus = "uploaded";
      } catch (err) {
        console.warn("[EventService] Storage upload error:", err);
        newEvent.uploadStatus = "failed";
      }
    } else {
      newEvent.uploadStatus = "no_image";
    }

    // 4. Dispatch to AI Wildlife Inference Service (if available)
    await this.dispatchToAIService(newEvent, payload.imageBase64);

    // 5. Persist record
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("motionEvents").doc(payload.eventId).set(newEvent);
    } else {
      inMemoryEvents.set(payload.eventId, newEvent);
      if (inMemoryEvents.size > 200) {
        const oldestKey = inMemoryEvents.keys().next().value;
        if (oldestKey) inMemoryEvents.delete(oldestKey);
      }
    }

    // 6. Generate motion alert
    await AlertService.createAlert({
      type: "motion_detected",
      severity: "info",
      title: "Motion Detected",
      message: `PIR sensor triggered on ${deviceName}.`,
      deviceId: payload.deviceId,
      deviceName,
      eventId: payload.eventId,
    });

    // 7. Generate wildlife alert if any animals identified
    if (newEvent.detections.length > 0) {
      const topAnimal = newEvent.detections[0];
      await AlertService.createAlert({
        type: "wildlife_detected",
        severity: "info",
        title: `Wildlife Sighted: ${topAnimal.label.toUpperCase()}`,
        message: `${topAnimal.label} detected by ${deviceName} with ${(topAnimal.confidence * 100).toFixed(0)}% confidence.`,
        deviceId: payload.deviceId,
        deviceName,
        eventId: payload.eventId,
        metadata: { label: topAnimal.label, confidence: topAnimal.confidence },
      });
    }

    return { event: newEvent, isDuplicate: false };
  }

  private static async dispatchToAIService(event: MotionEvent, imageBase64?: string): Promise<void> {
    if (!imageBase64) {
      event.aiStatus = "no_image";
      return;
    }

    const aiUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000); // 4 second timeout

      // Prepare payload with actual captured image
      const formData = new FormData();
      const buffer = Buffer.from(imageBase64, "base64");
      const blob = new Blob([buffer], { type: "image/jpeg" });
      formData.append("image", blob, `${event.eventId}.jpg`);

      const res = await fetch(`${aiUrl}/detect`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        event.aiStatus = "completed";
        event.aiModel = data.model_name;
        event.inferenceTimeMs = data.inference_time_ms;
        event.detections = data.detections || [];
      } else {
        event.aiStatus = "failed";
      }
    } catch {
      // AI Service not running or unreachable
      event.aiStatus = "not_configured";
    }
  }
}
