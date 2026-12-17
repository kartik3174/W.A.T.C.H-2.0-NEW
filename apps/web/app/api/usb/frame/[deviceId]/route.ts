import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier } from "@/lib/storage-service";
import { UsbService } from "@/lib/usb-service";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ deviceId: string }> }
) {
  const auth = requireRole(request, ["administrator", "operator", "viewer"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
      { status: auth.status }
    );
  }

  const { deviceId: rawDeviceId } = await context.params;
  let safeDeviceId: string;
  try {
    safeDeviceId = sanitizeIdentifier(rawDeviceId);
  } catch {
    return NextResponse.json(
      { error: "InvalidDeviceId", message: "Invalid deviceId format" },
      { status: 400 }
    );
  }

  const frame = UsbService.getPreviewFrame(safeDeviceId);
  if (!frame) {
    return NextResponse.json(
      { error: "NoPreviewFrame", message: "No active USB preview frame available" },
      { status: 404 }
    );
  }

  return new NextResponse(new Uint8Array(frame.buffer), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

