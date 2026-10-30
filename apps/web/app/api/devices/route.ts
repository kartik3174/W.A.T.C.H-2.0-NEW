import { NextResponse } from "next/server";
import { DeviceService } from "@/lib/device-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const demoParam = searchParams.get("demo");
    const demoOverride = demoParam !== null ? demoParam === "true" : undefined;

    const devices = await DeviceService.getAllDevices({ demoOverride });
    return NextResponse.json({ devices });
  } catch (error) {
    console.error("[API /devices] Error:", error);
    return NextResponse.json({ error: "Failed to retrieve devices" }, { status: 500 });
  }
}
