import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier } from "@/lib/storage-service";
import { UsbService } from "@/lib/usb-service";

export const dynamic = "force-dynamic";

const UsbStreamControlSchema = z.object({
  deviceId: z.string().min(1).max(64).default("WATCH-CAM-001"),
  action: z.enum(["start", "stop"]),
});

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
    return NextResponse.json({ error: "BadRequest", message: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = UsbStreamControlSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "ValidationError", message: parsed.error.issues[0]?.message || "Invalid stream command" },
      { status: 400 }
    );
  }

  let safeDeviceId: string;
  try {
    safeDeviceId = sanitizeIdentifier(parsed.data.deviceId);
  } catch {
    return NextResponse.json(
      { error: "InvalidDeviceId", message: "Invalid deviceId format" },
      { status: 400 }
    );
  }

  const cmd = parsed.data.action === "start" ? "START_USB_STREAM" : "STOP_USB_STREAM";
  const queued = UsbService.enqueueCommand(safeDeviceId, cmd);

  return NextResponse.json(
    {
      success: true,
      action: parsed.data.action,
      queued,
      usbStatus: UsbService.getStatus(safeDeviceId),
    },
    { status: 202 }
  );
}

