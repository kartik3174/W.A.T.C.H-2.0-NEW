import { NextResponse } from "next/server";
import { AnalyticsService } from "@/lib/analytics-service";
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

    const summary = await AnalyticsService.getSummary();
    const species = await AnalyticsService.getSpeciesDistribution();
    const daily = await AnalyticsService.getDailyActivity(7);
    const uptimes = await AnalyticsService.getDeviceUptimeStats();

    return NextResponse.json({
      summary,
      speciesDistribution: species,
      dailyActivity: daily,
      uptimes,
    });
  } catch (error) {
    console.error("[API /analytics/summary] Error:", error);
    return NextResponse.json({ error: "Failed to load analytics summary" }, { status: 500 });
  }
}
