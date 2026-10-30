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
      return NextResponse.json({ error: `Device ${deviceId} not found` }, { status: 404 });
    }

    return NextResponse.json({ device });
  } catch (error) {
    console.error("[API /devices/[deviceId]] Error:", error);
    return NextResponse.json({ error: "Failed to retrieve device details" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: { deviceId: string } }
) {
  try {
    const { deviceId } = params;
    const body = await request.json();
    const { deviceName } = body;

    if (!deviceName || typeof deviceName !== "string") {
      return NextResponse.json({ error: "deviceName string required" }, { status: 400 });
    }

    const updated = await DeviceService.updateDeviceName(deviceId, deviceName);
    if (!updated) {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, deviceId, deviceName });
  } catch (error) {
    console.error("[API PATCH /devices/[deviceId]] Error:", error);
    return NextResponse.json({ error: "Failed to update device" }, { status: 500 });
  }
}
