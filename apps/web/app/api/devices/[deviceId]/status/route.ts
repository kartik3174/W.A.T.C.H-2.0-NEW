import { NextResponse } from "next/server";
import { DeviceService } from "@/lib/device-service";

export async function GET(
  request: Request,
  { params }: { params: { deviceId: string } }
) {
  try {
    const { deviceId } = params;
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
