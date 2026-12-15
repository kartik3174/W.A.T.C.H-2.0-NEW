import { NextResponse } from "next/server";
import { DeviceService } from "@/lib/device-service";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier } from "@/lib/storage-service";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ deviceId: string }> }
) {
  try {
    const auth = requireRole(request, ["administrator", "operator", "viewer"]);
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error }, { status: auth.status });
    }

    const resolvedParams = await params;
    let safeDeviceId: string;
    try {
      safeDeviceId = sanitizeIdentifier(resolvedParams.deviceId);
    } catch {
      return NextResponse.json({ error: "Invalid deviceId format" }, { status: 400 });
    }

    const device = await DeviceService.getDeviceById(safeDeviceId);
    if (!device) {
      return NextResponse.json({ error: `Device ${safeDeviceId} not found` }, { status: 404 });
    }

    return NextResponse.json({ device });
  } catch (error) {
    console.error("[API /devices/[deviceId]] Error:", error);
    return NextResponse.json({ error: "Failed to retrieve device details" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ deviceId: string }> }
) {
  try {
    // Only administrators and operators can update device configuration
    const auth = requireRole(request, ["administrator", "operator"]);
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error }, { status: auth.status });
    }

    const resolvedParams = await params;
    let safeDeviceId: string;
    try {
      safeDeviceId = sanitizeIdentifier(resolvedParams.deviceId);
    } catch {
      return NextResponse.json({ error: "Invalid deviceId format" }, { status: 400 });
    }

    const body = await request.json();
    const { deviceName } = body;

    if (!deviceName || typeof deviceName !== "string" || deviceName.trim().length === 0) {
      return NextResponse.json({ error: "deviceName non-empty string required" }, { status: 400 });
    }

    const sanitizedName = deviceName.trim().slice(0, 64);
    const updated = await DeviceService.updateDeviceName(safeDeviceId, sanitizedName);
    if (!updated) {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, deviceId: safeDeviceId, deviceName: sanitizedName });
  } catch (error) {
    console.error("[API PATCH /devices/[deviceId]] Error:", error);
    return NextResponse.json({ error: "Failed to update device" }, { status: 500 });
  }
}
