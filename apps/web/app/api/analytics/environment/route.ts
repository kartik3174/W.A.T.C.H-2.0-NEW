import { NextResponse } from "next/server";
import { SensorService } from "@/lib/sensor-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 24;

    const history = await SensorService.getHistory(limit);

    // Format for Recharts consumption
    const chartData = history.map((pt) => ({
      time: new Date(pt.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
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
