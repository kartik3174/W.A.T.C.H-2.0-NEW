import { NextResponse } from "next/server";
import { DeviceService } from "@/lib/device-service";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier } from "@/lib/storage-service";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ deviceId: string }> }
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
    let deviceId: string;
    try {
      deviceId = sanitizeIdentifier(resolvedParams.deviceId);
    } catch {
      return NextResponse.json({ error: "Invalid deviceId format" }, { status: 400 });
    }

    const device = await DeviceService.getDeviceById(deviceId);

    if (!device) {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }

    return NextResponse.json({
      deviceId: device.deviceId,
      status: device.status,
      lastSeen: device.lastSeen,
      rssi: device.rssi,
      ipAddress: device.ipAddress,
      streamUrl: device.streamUrl,
      capabilities: device.capabilities,
    });
  } catch (error) {
    console.error("[API /devices/[deviceId]/status] Error:", error);
    return NextResponse.json({ error: "Failed to retrieve device status" }, { status: 500 });
  }
}
