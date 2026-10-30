import { NextResponse } from "next/server";
import { StorageService, sanitizeIdentifier } from "@/lib/storage-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const deviceId = searchParams.get("deviceId");
    const eventId = searchParams.get("eventId");
    const ext = searchParams.get("ext") || "jpg";

    if (!deviceId || !eventId) {
      return NextResponse.json(
        { error: "Missing required query parameters: 'deviceId' and 'eventId'." },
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

    const fileResult = await StorageService.getLocalImageFile(safeDeviceId, safeEventId, ext);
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
      { error: "InternalError", message: error.message || "Failed to serve image." },
      { status: 500 }
    );
  }
}
