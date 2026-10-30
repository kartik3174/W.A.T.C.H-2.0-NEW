import { NextResponse } from "next/server";
import { StorageService, sanitizeIdentifier } from "@/lib/storage-service";
import { requireRole } from "@/lib/auth-service";

export const dynamic = "force-dynamic";

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);

export async function GET(request: Request) {
  try {
    // Require authenticated session to view private captures
    const auth = requireRole(request, ["administrator", "operator", "viewer"]);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const deviceId = searchParams.get("deviceId");
    const eventId = searchParams.get("eventId");
    const rawExt = (searchParams.get("ext") || "jpg").toLowerCase().trim();

    if (!deviceId || !eventId) {
      return NextResponse.json(
        { error: "Missing required query parameters: 'deviceId' and 'eventId'." },
        { status: 400 }
      );
    }

    if (!ALLOWED_EXTENSIONS.has(rawExt)) {
      return NextResponse.json(
        { error: "InvalidExtension", message: "Only jpg, png, or webp extensions are supported." },
        { status: 400 }
      );
    }

    let safeDeviceId: string;
    let safeEventId: string;
    try {
      safeDeviceId = sanitizeIdentifier(deviceId);
      safeEventId = sanitizeIdentifier(eventId);
    } catch (err: any) {
      return NextResponse.json(
        { error: "Invalid identifier", message: err.message },
        { status: 400 }
      );
    }

    const fileResult = await StorageService.getLocalImageFile(safeDeviceId, safeEventId, rawExt);
    if (!fileResult) {
      return NextResponse.json(
        { error: "ImageNotFound", message: "Requested capture file does not exist." },
        { status: 404 }
      );
    }

    return new Response(new Uint8Array(fileResult.buffer), {
      status: 200,
      headers: {
        "Content-Type": fileResult.contentType,
        "Content-Length": fileResult.buffer.length.toString(),
        "Cache-Control": "private, max-age=86400, no-transform",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: "InternalError", message: "Failed to serve image." },
      { status: 500 }
    );
  }
}
