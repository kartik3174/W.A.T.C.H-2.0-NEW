import { NextResponse } from "next/server";
import { EventService } from "@/lib/event-service";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier } from "@/lib/storage-service";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> }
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
    let eventId: string;
    try {
      eventId = sanitizeIdentifier(resolvedParams.eventId);
    } catch {
      return NextResponse.json({ error: "Invalid eventId format" }, { status: 400 });
    }

    const event = await EventService.getEventById(eventId);

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    return NextResponse.json({ event });
  } catch (error) {
    console.error("[API /events/[eventId]] Error:", error);
    return NextResponse.json({ error: "Failed to retrieve event" }, { status: 500 });
  }
}
