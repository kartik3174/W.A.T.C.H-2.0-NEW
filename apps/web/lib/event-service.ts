import fs from "fs";
import path from "path";
import { MotionEvent, MotionEventPayload, DetectedWildlife, AIProcessingStatus } from "@watch/shared-types";
import type { Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getAdminFirestore, isFirebaseConfigured } from "./firebase/admin";
import { StorageService } from "./storage-service";
import { DEMO_EVENTS } from "./mock-data";
import { isDemoMode, DeviceService } from "./device-service";
import { AlertService } from "./alert-service";

declare global {
  var __watchInMemoryEvents: Map<string, MotionEvent> | undefined;
  var __watchEventsMtimeMs: number | undefined;
}

const EVENTS_FILE_PATH = path.resolve(process.cwd(), "storage", "events.json");

function isTestOrBuildEnv(): boolean {
  return (
    Boolean(process.env.VITEST) ||
    process.env.NODE_ENV === "test" ||
    process.env.NEXT_PHASE === "phase-production-build"
  );
}

function isTestArtifactEventId(eventId: string): boolean {
  return eventId.startsWith("IMG-TEST-") || eventId.startsWith("sec-evt-");
}

function mergeEventsFromDisk(map: Map<string, MotionEvent>) {
  if (isTestOrBuildEnv()) return;

  try {
    if (fs.existsSync(EVENTS_FILE_PATH)) {
      const stat = fs.statSync(EVENTS_FILE_PATH);
      if (globalThis.__watchEventsMtimeMs && stat.mtimeMs <= globalThis.__watchEventsMtimeMs) {
        return;
      }
      const raw = fs.readFileSync(EVENTS_FILE_PATH, "utf-8").trim();
      if (raw.length > 0) {
        const list = JSON.parse(raw) as MotionEvent[];
        for (const evt of list) {
          if (evt && evt.eventId && !isTestArtifactEventId(evt.eventId)) {
            map.set(evt.eventId, evt);
          }
        }
      }
      globalThis.__watchEventsMtimeMs = stat.mtimeMs;
    }
  } catch (err) {
    console.warn("[EventService] Could not read storage/events.json:", err);
  }
}

function initEventsStore(): Map<string, MotionEvent> {
  if (globalThis.__watchInMemoryEvents && globalThis.__watchInMemoryEvents.size > 0) {
    return globalThis.__watchInMemoryEvents;
  }
  const map = new Map<string, MotionEvent>();

  if (isTestOrBuildEnv()) {
    globalThis.__watchInMemoryEvents = map;
    return map;
  }

  // 1. Read existing events.json if present
  mergeEventsFromDisk(map);

  // 2. Discover existing real capture files from storage/captures/
  let discoveredNew = false;
  try {
    const baseCapturesDir = path.resolve(process.cwd(), "storage", "captures");
    if (fs.existsSync(baseCapturesDir)) {
      const deviceDirs = fs.readdirSync(baseCapturesDir);
      for (const devId of deviceDirs) {
        const devPath = path.join(baseCapturesDir, devId);
        if (fs.statSync(devPath).isDirectory()) {
          const files = fs.readdirSync(devPath);
          for (const file of files) {
            const ext = path.extname(file).replace(".", "").toLowerCase();
            if (["jpg", "jpeg", "png", "webp"].includes(ext)) {
              const eventId = path.parse(file).name;
              if (!isTestArtifactEventId(eventId) && !map.has(eventId)) {
                const stat = fs.statSync(path.join(devPath, file));
                discoveredNew = true;
                map.set(eventId, {
                  eventId,
                  deviceId: devId,
                  deviceName: devId,
                  timestamp: stat.mtime.toISOString(),
                  motionDetected: !eventId.includes("-SNAP-"),
                  uploadStatus: "uploaded",
                  imageUrl: `/api/images/serve?deviceId=${encodeURIComponent(devId)}&eventId=${encodeURIComponent(eventId)}&ext=${ext}`,
                  temperatureAtCapture: null,
                  humidityAtCapture: null,
                  aiStatus: "completed",
                  detections: [],
                  isDemo: false,
                });
              }
            }
          }
        }
      }
    }
  } catch (scanErr) {
    console.warn("[EventService] Directory scan error:", scanErr);
  }

  // Save index back to disk only when new captures were discovered
  if (discoveredNew && map.size > 0) {
    persistEventsToDisk(map);
  }

  globalThis.__watchInMemoryEvents = map;
  return map;
}

function persistEventsToDisk(map: Map<string, MotionEvent>) {
  if (isTestOrBuildEnv()) return;

  try {
    const list = Array.from(map.values())
      .filter((evt) => evt && evt.eventId && !isTestArtifactEventId(evt.eventId))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    const dir = path.dirname(EVENTS_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // Atomic write via temp file + rename to prevent JSON corruption across concurrent workers
    const tmpPath = `${EVENTS_FILE_PATH}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(list, null, 2), "utf-8");
    fs.renameSync(tmpPath, EVENTS_FILE_PATH);

    const stat = fs.statSync(EVENTS_FILE_PATH);
    globalThis.__watchEventsMtimeMs = stat.mtimeMs;
  } catch (err) {
    console.warn("[EventService] Could not persist events to disk:", err);
  }
}

const inMemoryEvents: Map<string, MotionEvent> = initEventsStore();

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
      let query: Query = db.collection("motionEvents").orderBy("timestamp", "desc");

      if (options?.deviceId) {
        query = query.where("deviceId", "==", options.deviceId);
      }
      if (options?.limit) {
        query = query.limit(options.limit);
      }

      const snap = await query.get();
      realEvents = snap.docs.map((doc: QueryDocumentSnapshot) => doc.data() as MotionEvent);
    } else {
      mergeEventsFromDisk(inMemoryEvents);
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
      mergeEventsFromDisk(inMemoryEvents);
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
      persistEventsToDisk(inMemoryEvents);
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

  static async saveManualSnapshot(params: {
    deviceId: string;
    imageBuffer: Buffer;
    temperature?: number | null;
    humidity?: number | null;
    runAiDetection?: boolean;
  }): Promise<MotionEvent> {
    const eventId = `${params.deviceId}-SNAP-${Date.now()}`;
    const device = await DeviceService.getDeviceById(params.deviceId, false);
    const deviceName = device ? device.deviceName : params.deviceId;
    const nowIso = new Date().toISOString();

    const stored = await StorageService.saveImage(
      params.imageBuffer,
      params.deviceId,
      eventId,
      "image/jpeg"
    );

    const snapshotEvent: MotionEvent = {
      eventId,
      deviceId: params.deviceId,
      deviceName,
      timestamp: nowIso,
      motionDetected: false,
      temperatureAtCapture: params.temperature ?? null,
      humidityAtCapture: params.humidity ?? null,
      uploadStatus: "uploaded",
      imageUrl: stored.imageUrl,
      storagePath: stored.storagePath,
      aiStatus: params.runAiDetection ? "pending" : "completed",
      detections: [],
      isDemo: false,
    };

    if (params.runAiDetection) {
      await this.dispatchToAIService(snapshotEvent, params.imageBuffer.toString("base64"));
    }

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("motionEvents").doc(eventId).set(snapshotEvent);
    } else {
      inMemoryEvents.set(eventId, snapshotEvent);
      persistEventsToDisk(inMemoryEvents);
    }

    if (params.runAiDetection && snapshotEvent.detections.length > 0) {
      const topAnimal = snapshotEvent.detections[0];
      await AlertService.createAlert({
        type: "wildlife_detected",
        severity: "info",
        title: `Wildlife Sighted: ${topAnimal.label.toUpperCase()}`,
        message: `${topAnimal.label} detected by ${deviceName} with ${(topAnimal.confidence * 100).toFixed(0)}% confidence.`,
        deviceId: params.deviceId,
        deviceName,
        eventId,
        metadata: { label: topAnimal.label, confidence: topAnimal.confidence },
      });
    }

    return snapshotEvent;
  }

  static async attachSnapshotToEvent(params: {
    deviceId: string;
    eventId: string;
    imageBuffer: Buffer;
  }): Promise<MotionEvent | null> {
    const existing = await this.getEventById(params.eventId, false);
    if (!existing || existing.deviceId !== params.deviceId) {
      return null;
    }

    const stored = await StorageService.saveImage(
      params.imageBuffer,
      params.deviceId,
      params.eventId,
      "image/jpeg"
    );

    const updated: MotionEvent = {
      ...existing,
      imageUrl: stored.imageUrl,
      storagePath: stored.storagePath,
      uploadStatus: "uploaded",
    };

    await this.dispatchToAIService(updated, params.imageBuffer.toString("base64"));

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("motionEvents").doc(params.eventId).set(updated, { merge: true });
    } else {
      inMemoryEvents.set(params.eventId, updated);
      persistEventsToDisk(inMemoryEvents);
    }

    if (updated.detections.length > 0) {
      const topAnimal = updated.detections[0];
      await AlertService.createAlert({
        type: "wildlife_detected",
        severity: "info",
        title: `Wildlife Sighted: ${topAnimal.label.toUpperCase()}`,
        message: `${topAnimal.label} detected by ${updated.deviceName} with ${(topAnimal.confidence * 100).toFixed(0)}% confidence.`,
        deviceId: updated.deviceId,
        deviceName: updated.deviceName,
        eventId: updated.eventId,
        metadata: { label: topAnimal.label, confidence: topAnimal.confidence },
      });
    }

    return updated;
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

      const aiServiceToken = process.env.AI_SERVICE_TOKEN?.trim();
      const headers: Record<string, string> = {};
      if (aiServiceToken) {
        headers["X-Service-Token"] = aiServiceToken;
      }

      const res = await fetch(`${aiUrl}/detect`, {
        method: "POST",
        headers,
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
