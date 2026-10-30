import { NextResponse } from "next/server";
import { z } from "zod";
import { SensorService } from "@/lib/sensor-service";
import { enforceDeviceAuth } from "@/lib/device-auth";

const ingestSchema = z.object({
  deviceId: z.string().min(1, "deviceId is required"),
  temperature: z.number().nullable().optional(),
  humidity: z.number().nullable().optional(),
  isValid: z.boolean().default(true),
  timestamp: z.string().datetime().optional(),
});

export async function POST(request: Request) {
  try {
    const authError = enforceDeviceAuth(request);
    if (authError) return authError;

    const body = await request.json();
    const parsed = ingestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { reading, alertCreated } = await SensorService.ingestReading({
      deviceId: parsed.data.deviceId,
      temperature: parsed.data.temperature ?? undefined,
      humidity: parsed.data.humidity ?? undefined,
      isValid: parsed.data.isValid,
      timestamp: parsed.data.timestamp,
    });

    return NextResponse.json(
      {
        success: true,
        reading,
        alertCreated,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[API /sensors/ingest] Error:", error);
    return NextResponse.json({ error: "Failed to ingest sensor telemetry" }, { status: 500 });
  }
}
