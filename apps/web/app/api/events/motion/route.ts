import { NextResponse } from "next/server";
import { z } from "zod";
import { EventService } from "@/lib/event-service";
import { enforceDeviceAuth } from "@/lib/device-auth";

const motionEventSchema = z.object({
  eventId: z.string().min(1, "eventId is required"),
  deviceId: z.string().min(1, "deviceId is required"),
  timestamp: z.string().optional(),
  motionDetected: z.boolean().default(true),
  temperature: z.number().nullable().optional(),
  humidity: z.number().nullable().optional(),
  imageBase64: z.string().optional(),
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
