import { NextResponse } from "next/server";
import { z } from "zod";
import { EventService } from "@/lib/event-service";
import { enforceDeviceAuth } from "@/lib/device-auth";
import { sanitizeIdentifier, MAX_IMAGE_SIZE_BYTES } from "@/lib/storage-service";

const MAX_BASE64_LEN = Math.ceil((MAX_IMAGE_SIZE_BYTES * 4) / 3) + 1024;

const motionEventSchema = z.object({
  eventId: z
    .string()
    .trim()
    .min(1, "eventId is required")
    .refine((val) => {
      try {
        sanitizeIdentifier(val);
        return true;
      } catch {
        return false;
      }
    }, "Invalid eventId format"),
  deviceId: z
    .string()
    .trim()
    .min(1, "deviceId is required")
    .refine((val) => {
      try {
        sanitizeIdentifier(val);
        return true;
      } catch {
        return false;
      }
    }, "Invalid deviceId format"),
  timestamp: z.string().optional(),
  motionDetected: z.boolean().default(true),
  temperature: z.number().nullable().optional(),
  humidity: z.number().nullable().optional(),
  imageBase64: z.string().max(MAX_BASE64_LEN, "Image payload exceeds maximum size limit.").optional(),
  sdCardSaved: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const authError = enforceDeviceAuth(request);
    if (authError) return authError;

    const body = await request.json();
    
    // Header can provide or override eventId for network retry idempotency
    const headerEventId = request.headers.get("x-event-id");
    if (headerEventId && !body.eventId) {
      body.eventId = headerEventId;
    }

    const parsed = motionEventSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { event, isDuplicate } = await EventService.ingestMotionEvent({
      eventId: parsed.data.eventId,
      deviceId: parsed.data.deviceId,
      timestamp: parsed.data.timestamp,
      motionDetected: parsed.data.motionDetected,
      temperature: parsed.data.temperature,
      humidity: parsed.data.humidity,
      imageBase64: parsed.data.imageBase64,
      sdCardSaved: parsed.data.sdCardSaved,
    });

    return NextResponse.json(
      {
        success: true,
        eventId: event.eventId,
        isDuplicate,
        aiStatus: event.aiStatus,
        detections: event.detections,
        event,
      },
      { status: isDuplicate ? 200 : 201 }
    );
  } catch (error) {
    console.error("[API /events/motion] Error:", error);
    return NextResponse.json({ error: "Failed to record motion event" }, { status: 500 });
  }
}
