import { NextResponse } from "next/server";
import { SensorService } from "@/lib/sensor-service";

export async function GET(
  request: Request,
  { params }: { params: { deviceId: string } }
) {
  try {
    const { deviceId } = params;
    const reading = await SensorService.getLatestReading(deviceId);

    return NextResponse.json({
      deviceId,
      sensors: reading || {
        temperature: null,
        humidity: null,
        isValid: false,
        message: "No sensor readings recorded for this device",
      },
    });
  } catch (error) {
    console.error("[API /devices/[deviceId]/sensors] Error:", error);
    return NextResponse.json({ error: "Failed to retrieve device sensor data" }, { status: 500 });
  }
}
