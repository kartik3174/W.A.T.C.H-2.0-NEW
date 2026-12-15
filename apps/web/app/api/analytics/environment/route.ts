import { NextResponse } from "next/server";
import { SensorService } from "@/lib/sensor-service";
import { formatShortTime } from "@/lib/utils";
import { requireRole } from "@/lib/auth-service";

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
    const parsedLimit = parseInt(searchParams.get("limit") || "24", 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : 24;

    const history = await SensorService.getHistory(limit);

    // Format for Recharts consumption
    const chartData = history.map((pt) => ({
      time: formatShortTime(pt.timestamp),
      timestamp: pt.timestamp,
      temperature: pt.temperature,
      humidity: pt.humidity,
    }));

    return NextResponse.json({ history: chartData });
  } catch (error) {
    console.error("[API /analytics/environment] Error:", error);
    return NextResponse.json({ error: "Failed to load environmental history" }, { status: 500 });
  }
}
