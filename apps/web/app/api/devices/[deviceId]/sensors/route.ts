import { NextResponse } from "next/server";
import { SensorService } from "@/lib/sensor-service";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier } from "@/lib/storage-service";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ deviceId: string }> }
) {
  try {
    const auth = requireRole(request, ["administrator", "operator", "viewer"]);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    const resolvedParams = await params;
    let deviceId: string;
    try {
      deviceId = sanitizeIdentifier(resolvedParams.deviceId);
    } catch {
      return NextResponse.json({ error: "Invalid deviceId format" }, { status: 400 });
    }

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
