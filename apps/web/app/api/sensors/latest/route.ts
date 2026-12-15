import { NextResponse } from "next/server";
import { SensorService } from "@/lib/sensor-service";
import { AnalyticsService } from "@/lib/analytics-service";
import { formatShortTime } from "@/lib/utils";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier } from "@/lib/storage-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = requireRole(request, ["administrator", "operator", "viewer"]);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const rawDeviceId = searchParams.get("deviceId");
    let deviceId: string | undefined;
    if (rawDeviceId) {
      try {
        deviceId = sanitizeIdentifier(rawDeviceId);
      } catch {
        return NextResponse.json({ error: "Invalid deviceId format" }, { status: 400 });
      }
    }

    const reading = await SensorService.getLatestReading(deviceId);
    const history = await SensorService.getHistory(24, { deviceId });
    const summary = await AnalyticsService.getSummary();

    return NextResponse.json({
      reading: reading || {
        temperature: null,
        humidity: null,
        isValid: false,
        timestamp: new Date().toISOString(),
      },
      history: history.map((pt) => ({
        time: formatShortTime(pt.timestamp),
        timestamp: pt.timestamp,
        temperature: pt.temperature,
        humidity: pt.humidity,
        deviceId: pt.deviceId,
      })),
      summary,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[API /sensors/latest] Error:", error);
    return NextResponse.json({ error: "Failed to fetch latest sensors" }, { status: 500 });
  }
}

