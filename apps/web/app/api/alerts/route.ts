import { NextResponse } from "next/server";
import { AlertService } from "@/lib/alert-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 50;
    const alerts = await AlertService.getAlerts(limit);
    return NextResponse.json({ alerts, unreadCount: alerts.filter((a) => !a.read).length });
  } catch (error) {
    console.error("[API /alerts] Error:", error);
    return NextResponse.json({ error: "Failed to load alerts" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const { alertId } = body;

    if (!alertId || typeof alertId !== "string") {
      return NextResponse.json({ error: "alertId is required" }, { status: 400 });
    }

    const success = await AlertService.markAsRead(alertId);
    return NextResponse.json({ success, alertId, read: true });
  } catch (error) {
    console.error("[API PATCH /alerts] Error:", error);
    return NextResponse.json({ error: "Failed to update alert" }, { status: 500 });
  }
}
