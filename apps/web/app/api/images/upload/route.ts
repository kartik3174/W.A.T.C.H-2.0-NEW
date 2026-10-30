import { NextResponse } from "next/server";
import { StorageService, sanitizeIdentifier, MAX_IMAGE_SIZE_BYTES } from "@/lib/storage-service";
import { enforceDeviceAuth } from "@/lib/device-auth";
import { isDemoMode } from "@/lib/device-service";
import { checkRateLimit, getClientIp } from "@/lib/rate-limiter";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const authError = enforceDeviceAuth(request);
    if (authError) return authError;

    const clientIp = getClientIp(request);
    const contentType = request.headers.get("content-type") || "";
    let buffer: Buffer | null = null;
    let deviceId = "";
    let eventId = "";
    let declaredType = "image/jpeg";
    let isDemoParam = false;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      deviceId = (formData.get("deviceId") as string) || "";
      eventId = (formData.get("eventId") as string) || "";
      isDemoParam = formData.get("isDemo") === "true";

      if (!file) {
        return NextResponse.json({ error: "Missing required 'file' in form-data payload." }, { status: 400 });
      }

      if (file.size > MAX_IMAGE_SIZE_BYTES) {
        return NextResponse.json(
          { error: `File size exceeds ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB maximum limit.` },
          { status: 413 }
        );
      }

      const arrayBuffer = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      declaredType = file.type || "image/jpeg";
    } else if (contentType.includes("application/json")) {
      const json = await request.json();
      deviceId = json.deviceId || "";
      eventId = json.eventId || "";
      isDemoParam = Boolean(json.isDemo);

      if (!json.imageBase64) {
        return NextResponse.json({ error: "Missing required 'imageBase64' in JSON payload." }, { status: 400 });
      }

      // Check approximate base64 payload size before full buffer allocation
      if (json.imageBase64.length > (MAX_IMAGE_SIZE_BYTES * 4) / 3 + 1024) {
        return NextResponse.json(
          { error: `Payload exceeds ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB maximum limit.` },
          { status: 413 }
        );
      }

      buffer = Buffer.from(json.imageBase64, "base64");
      declaredType = json.contentType || "image/jpeg";
    } else {
      return NextResponse.json(
        { error: "Unsupported Content-Type. Use multipart/form-data or application/json." },
        { status: 415 }
      );
    }

    if (!deviceId || !eventId) {
      return NextResponse.json(
        { error: "Missing required fields: 'deviceId' and 'eventId' are mandatory." },
        { status: 400 }
      );
    }

    // Strict identifier validation
    try {
      deviceId = sanitizeIdentifier(deviceId);
      eventId = sanitizeIdentifier(eventId);
    } catch (err: any) {
      return NextResponse.json(
        { error: "Invalid identifier", message: err.message },
        { status: 400 }
      );
    }

    // Rate limiting: 60 uploads per minute per device
    const rateCheck = checkRateLimit(deviceId || clientIp, {
      maxRequests: 60,
      windowSeconds: 60,
      prefix: "img_upload",
    });

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: "TooManyRequests",
          message: `Upload rate limit exceeded. Retry after ${rateCheck.resetSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    // Demo handling
    if (isDemoParam) {
      if (!isDemoMode()) {
        return NextResponse.json(
          { error: "Demo uploads are forbidden in hardware mode. Real image required." },
          { status: 403 }
        );
      }
      return NextResponse.json({
        success: true,
        mockUpload: true,
        isDemo: true,
        imageUrl: "/placeholder-wildlife.jpg",
        storagePath: `demo/${deviceId}/${eventId}.jpg`,
      });
    }

    if (!buffer || buffer.length === 0) {
      return NextResponse.json({ error: "Image buffer is empty." }, { status: 400 });
    }

    if (buffer.length > MAX_IMAGE_SIZE_BYTES) {
      return NextResponse.json(
        { error: `Image size exceeds ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB limit.` },
        { status: 413 }
      );
    }

    const stored = await StorageService.saveImage(buffer, deviceId, eventId, declaredType);

    return NextResponse.json({
      success: true,
      storagePath: stored.storagePath,
      imageUrl: stored.imageUrl,
      isDemo: false,
      mockUpload: false,
      bytesCount: stored.bytesCount,
    });
  } catch (error: any) {
    console.error("[API /images/upload] Error:", error?.message || error);
    return NextResponse.json(
      { error: "UploadFailed", message: "Failed to process image upload." },
      { status: 500 }
    );
  }
}
