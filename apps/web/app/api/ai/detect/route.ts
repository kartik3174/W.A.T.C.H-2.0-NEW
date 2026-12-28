import { NextResponse } from "next/server";
import { EventService } from "@/lib/event-service";
import { AlertService } from "@/lib/alert-service";
import { DetectedWildlife } from "@watch/shared-types";
import { isDemoMode } from "@/lib/device-service";
import { checkRateLimit, getClientIp } from "@/lib/rate-limiter";
import { MAX_IMAGE_SIZE_BYTES, validateImageMagicBytes } from "@/lib/storage-service";

export const dynamic = "force-dynamic";

interface DetectionResultItem extends DetectedWildlife {
  announcement?: string;
}

// Wildlife catalog for demonstration simulations (only active when explicit demo mode is set)
const DEMO_SIMULATION_CATALOG = [
  { name: "Spotted Deer", category: "wildlife" as const, box: { x1: 0.2, y1: 0.25, x2: 0.75, y2: 0.82 } },
  { name: "Bengal Tiger", category: "wildlife" as const, box: { x1: 0.18, y1: 0.3, x2: 0.82, y2: 0.85 } },
  { name: "Black Bear", category: "wildlife" as const, box: { x1: 0.22, y1: 0.2, x2: 0.78, y2: 0.86 } },
  { name: "Asian Elephant", category: "wildlife" as const, box: { x1: 0.15, y1: 0.18, x2: 0.85, y2: 0.88 } },
  { name: "Gray Wolf", category: "wildlife" as const, box: { x1: 0.25, y1: 0.35, x2: 0.75, y2: 0.8 } },
  { name: "Red Fox", category: "wildlife" as const, box: { x1: 0.3, y1: 0.4, x2: 0.7, y2: 0.82 } },
  { name: "Person", category: "human" as const, box: { x1: 0.28, y1: 0.14, x2: 0.72, y2: 0.92 } },
  { name: "Woman", category: "human" as const, box: { x1: 0.28, y1: 0.12, x2: 0.72, y2: 0.92 } },
  { name: "Man", category: "human" as const, box: { x1: 0.26, y1: 0.14, x2: 0.74, y2: 0.94 } },
];

export async function POST(request: Request) {
  try {
    const clientIp = getClientIp(request);
    const rateCheck = checkRateLimit(clientIp, {
      maxRequests: 60,
      windowSeconds: 60,
      prefix: "ai_detect",
    });

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Inference rate limit exceeded. Please wait ${rateCheck.resetSeconds} seconds.`,
          totalDetections: 0,
          detections: [],
        },
        { status: 429 }
      );
    }

    const contentType = request.headers.get("content-type") || "";
    let imageBase64: string | undefined;
    let deviceId: string | undefined;
    let simulatePassage: string | undefined;

    if (contentType.includes("application/json")) {
      const json = await request.json();
      imageBase64 = json.imageBase64;
      deviceId = json.deviceId;
      simulatePassage = json.simulatePassage;

      if (imageBase64 && imageBase64.length > (MAX_IMAGE_SIZE_BYTES * 4) / 3 + 1024) {
        return NextResponse.json(
          {
            success: false,
            error: `Image payload exceeds maximum allowed size of ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB.`,
            totalDetections: 0,
            detections: [],
          },
          { status: 413 }
        );
      }
    } else if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("image") as Blob | null;
      deviceId = formData.get("deviceId") as string | undefined;
      simulatePassage = formData.get("simulatePassage") as string | undefined;

      if (file) {
        if (file.size > MAX_IMAGE_SIZE_BYTES) {
          return NextResponse.json(
            {
              success: false,
              error: `Image payload exceeds maximum allowed size of ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB.`,
              totalDetections: 0,
              detections: [],
            },
            { status: 413 }
          );
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        imageBase64 = buffer.toString("base64");
      }
    }

    const startTime = performance.now();
    const detections: DetectionResultItem[] = [];

    // =========================================================================
    // 1. Explicit Demo Simulation (Only allowed when in Demo Mode)
    // =========================================================================
    if (simulatePassage && isDemoMode()) {
      const target = simulatePassage.toLowerCase().trim();
      const match =
        DEMO_SIMULATION_CATALOG.find((s) => s.name.toLowerCase() === target) ||
        DEMO_SIMULATION_CATALOG.find((s) => s.name.toLowerCase().includes(target)) ||
        DEMO_SIMULATION_CATALOG[0];

      detections.push({
        label: match.name,
        category: match.category,
        confidence: match.name.toLowerCase().includes("woman") || match.name.toLowerCase().includes("man") ? 0.94 : 0.89,
        box: match.box,
        announcement: `${match.name} detected passing through camera field`,
      });

      const inferenceTimeMs = +(performance.now() - startTime).toFixed(1);

      return NextResponse.json({
        success: true,
        model: "Demonstration-Simulation-Engine",
        isDemo: true,
        isSimulation: true,
        inferenceTimeMs,
        totalDetections: detections.length,
        detections,
        announcement: detections[0].announcement,
        timestamp: new Date().toISOString(),
      });
    }

    // In production / hardware mode, reject artificial passage simulations
    if (simulatePassage && !isDemoMode() && !imageBase64) {
      return NextResponse.json(
        {
          success: false,
          error: "Simulated passages are disabled in hardware mode. Live camera frame required.",
          isDemo: false,
          totalDetections: 0,
          detections: [],
        },
        { status: 403 }
      );
    }

    // =========================================================================
    // 2. Production Inference: Forward image to Python FastAPI Wildlife AI Service
    // =========================================================================
    if (!imageBase64) {
      return NextResponse.json(
        {
          success: false,
          error: "Missing image frame for AI inference. Supply 'imageBase64' or multipart 'image' file.",
          totalDetections: 0,
          detections: [],
        },
        { status: 400 }
      );
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    const magicCheck = validateImageMagicBytes(buffer);
    if (!magicCheck.valid) {
      return NextResponse.json(
        {
          success: false,
          error: magicCheck.error || "Invalid image payload.",
          totalDetections: 0,
          detections: [],
        },
        { status: 400 }
      );
    }

    const aiUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";
    const aiServiceToken = process.env.AI_SERVICE_TOKEN?.trim();
    const isProduction = process.env.NODE_ENV === "production";
    if (isProduction && !aiServiceToken) {
      return NextResponse.json(
        { success: false, error: "AI service authentication is not configured." },
        { status: 503 }
      );
    }
    let modelName = "YOLO-Wildlife-Service";

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000); // 6s timeout for neural inference

      const pyFormData = new FormData();
      pyFormData.append("image", new Blob([buffer], { type: "image/jpeg" }), "frame.jpg");

      const headers: Record<string, string> = {};
      if (aiServiceToken) {
        headers["X-Service-Token"] = aiServiceToken;
      }

      let res: Response;
      try {
        res = await fetch(`${aiUrl}/detect`, {
          method: "POST",
          headers,
          body: pyFormData,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!res.ok) {
        const errorText = await res.text();
        console.warn("[API /ai/detect] AI service error:", res.status, errorText.slice(0, 300));
        return NextResponse.json(
          {
            success: false,
            error: isProduction
              ? `Wildlife AI inference service returned status ${res.status}.`
              : `Python AI microservice responded with error ${res.status}: ${errorText}`,
            model: "AI-Service-Error",
            totalDetections: 0,
            detections: [],
            isDemo: false,
          },
          { status: 502 }
        );
      }

      const data = await res.json();
      modelName = data.model_name || "Python-FastAPI-YOLO";

      if (data.detections && Array.isArray(data.detections)) {
        for (const d of data.detections) {
          detections.push({
            label: d.label,
            category: d.category || "wildlife",
            confidence: d.confidence,
            box: d.box,
            announcement: `${d.label} detected in camera frame`,
          });
        }
      }
    } catch (err: any) {
      console.warn("[API /ai/detect] Could not connect to Python AI microservice:", err?.message);
      return NextResponse.json(
        {
          success: false,
          error: isProduction
            ? "Wildlife AI inference service is currently unreachable."
            : `Python AI microservice is unreachable at ${aiUrl}. Ensure the wildlife-ai service is running.`,
          model: "Unreachable",
          totalDetections: 0,
          detections: [],
          isDemo: false,
        },
        { status: 503 }
      );
    }

    const inferenceTimeMs = +(performance.now() - startTime).toFixed(1);

    // =========================================================================
    // 3. Event and Alert Dispatch for Verified Real Detections
    // =========================================================================
    if (detections.length > 0 && deviceId) {
      const topDetection = detections[0];
      const eventId = `EVT-${Date.now().toString(36).toUpperCase()}`;

      try {
        await EventService.ingestMotionEvent({
          eventId,
          deviceId,
          timestamp: new Date().toISOString(),
          motionDetected: true,
          imageBase64,
        });

        await AlertService.createAlert({
          type: topDetection.category === "human" ? "motion_detected" : "wildlife_detected",
          severity: topDetection.category === "human" ? "warning" : "info",
          title: `${topDetection.category === "human" ? "Human Detected" : "Wildlife Detected"}: ${topDetection.label}`,
          message: `${topDetection.label} sighted on camera node ${deviceId} with ${(
            topDetection.confidence * 100
          ).toFixed(0)}% confidence.`,
          deviceId,
          eventId,
          metadata: {
            label: topDetection.label,
            confidence: topDetection.confidence,
            category: topDetection.category,
          },
        });
      } catch (err) {
        console.warn("[API /ai/detect] Could not auto-record event:", err);
      }
    }

    const primaryAnnouncement =
      detections.length > 0
        ? detections[0].announcement || `${detections[0].label} detected`
        : "No subjects detected in camera frame";

    return NextResponse.json({
      success: true,
      model: modelName,
      isDemo: false,
      inferenceTimeMs,
      totalDetections: detections.length,
      detections,
      announcement: primaryAnnouncement,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[API /ai/detect] Error:", error);
    const isProduction = process.env.NODE_ENV === "production";
    return NextResponse.json(
      {
        error: "DetectionProcessingFailed",
        message: "An error occurred while processing AI detection.",
        ...(isProduction ? {} : { details: String(error) }),
      },
      { status: 500 }
    );
  }
}
