import { NextResponse } from "next/server";
import { EventService } from "@/lib/event-service";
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

    const parsedLimit = parseInt(searchParams.get("limit") || "50", 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : 50;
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
