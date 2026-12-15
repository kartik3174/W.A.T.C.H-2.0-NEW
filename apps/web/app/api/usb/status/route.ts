import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-service";
import { DeviceService } from "@/lib/device-service";
import { UsbService } from "@/lib/usb-service";
import { sanitizeIdentifier } from "@/lib/storage-service";

export const dynamic = "force-dynamic";

const UsbCommandSchema = z.object({
  deviceId: z.string().min(1).max(64).default("WATCH-CAM-001"),
  cmd: z.enum(["CAPTURE_SNAPSHOT", "STATUS", "PING", "BUZZER_ON", "BUZZER_OFF", "SET_MODE", "REBOOT"]),
  mode: z.enum(["USB", "WIFI", "HYBRID"]).optional(),
});

export async function GET(request: NextRequest) {
  const auth = requireRole(request, ["administrator", "operator", "viewer"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
      { status: auth.status }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawDeviceId = searchParams.get("deviceId") || "WATCH-CAM-001";
  const deviceId = sanitizeIdentifier(rawDeviceId);

  const device = await DeviceService.getDeviceById(deviceId, false);
  const wifiOnline = Boolean(device && !device.isDemo && device.status === "online");
  const status = UsbService.getStatus(deviceId, wifiOnline);

  return NextResponse.json({
    ...status,
    deviceOnline: Boolean(status.esp32Verified || wifiOnline),
    wifiConnected: wifiOnline,
    ipAddress: device?.ipAddress || null,
  });
}

export async function POST(request: NextRequest) {
  const auth = requireRole(request, ["administrator", "operator"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
      { status: auth.status }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "BadRequest", message: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const parsed = UsbCommandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "ValidationError", message: parsed.error.issues[0]?.message || "Invalid command" },
      { status: 400 }
    );
  }

  const deviceId = sanitizeIdentifier(parsed.data.deviceId);
  const queued = UsbService.enqueueCommand(deviceId, parsed.data.cmd, parsed.data.mode);

  return NextResponse.json(
    {
      success: true,
      queued,
      usbStatus: UsbService.getStatus(deviceId),
    },
    { status: 202 }
  );
}

