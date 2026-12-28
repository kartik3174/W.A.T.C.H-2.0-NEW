import { NextResponse } from "next/server";
import { z } from "zod";
import { DeviceService } from "@/lib/device-service";
import { SensorService } from "@/lib/sensor-service";
import { enforceDeviceAuth } from "@/lib/device-auth";
import { sanitizeIdentifier } from "@/lib/storage-service";

const heartbeatSchema = z.object({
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
  uptimeSeconds: z.number().nonnegative(),
  rssi: z.number().optional(),
  freeHeap: z.number().optional(),
  temperature: z.number().nullable().optional(),
  humidity: z.number().nullable().optional(),
  status: z.enum(["online", "offline", "connecting", "reconnecting", "error"]).optional(),
});

export async function POST(request: Request) {
  try {
    const authError = enforceDeviceAuth(request);
    if (authError) return authError;

    const body = await request.json();
    const parsed = heartbeatSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const updated = await DeviceService.processHeartbeat({
      deviceId: parsed.data.deviceId,
      uptimeSeconds: parsed.data.uptimeSeconds,
      rssi: parsed.data.rssi,
      freeHeap: parsed.data.freeHeap,
      status: parsed.data.status,
    });

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Device is not registered. Register it before sending heartbeats." },
        { status: 404 }
      );
    }

    // If heartbeat also included sensor telemetry, ingest without duplicating sensor history points
    if (parsed.data.temperature !== undefined && parsed.data.temperature !== null) {
      const latest = await SensorService.getLatestReading(parsed.data.deviceId, { demoOverride: false });
      const now = Date.now();
      const lastIngestTime = latest?.timestamp ? new Date(latest.timestamp).getTime() : 0;
      // Ingest from heartbeat only if dedicated telemetry hasn't ingested in the last 15 seconds
      if (now - lastIngestTime > 15000) {
        await SensorService.ingestReading({
          deviceId: parsed.data.deviceId,
          temperature: parsed.data.temperature,
          humidity: parsed.data.humidity ?? undefined,
          isValid: true,
        });
      }
    }

    return NextResponse.json({
      success: true,
      deviceId: parsed.data.deviceId,
      status: updated?.status || "online",
      recordedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[API /devices/heartbeat] Error:", error);
    return NextResponse.json({ error: "Failed to process heartbeat" }, { status: 500 });
  }
}
