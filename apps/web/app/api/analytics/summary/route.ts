import { NextResponse } from "next/server";
import { AnalyticsService } from "@/lib/analytics-service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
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
