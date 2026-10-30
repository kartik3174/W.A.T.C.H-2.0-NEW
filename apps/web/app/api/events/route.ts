import { NextResponse } from "next/server";
import { EventService } from "@/lib/event-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const deviceId = searchParams.get("deviceId") || undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 50;
    const hasWildlifeOnly = searchParams.get("wildlifeOnly") === "true";
    const demoParam = searchParams.get("demo");
    const demoOverride = demoParam !== null ? demoParam === "true" : undefined;

    const events = await EventService.getEvents({
      deviceId,
      limit,
      hasWildlifeOnly,
      demoOverride,
    });

    return NextResponse.json({ events, total: events.length });
  } catch (error) {
    console.error("[API /events] Error:", error);
    return NextResponse.json({ error: "Failed to retrieve events" }, { status: 500 });
  }
}
