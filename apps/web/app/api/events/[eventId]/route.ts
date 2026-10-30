import { NextResponse } from "next/server";
import { EventService } from "@/lib/event-service";

export async function GET(
  request: Request,
  { params }: { params: { eventId: string } }
) {
  try {
    const { eventId } = params;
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
