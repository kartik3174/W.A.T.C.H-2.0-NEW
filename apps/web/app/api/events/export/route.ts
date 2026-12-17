import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import type { MotionEvent } from "@watch/shared-types";
import { requireRole } from "@/lib/auth-service";
import { EventService } from "@/lib/event-service";
import { sanitizeIdentifier } from "@/lib/storage-service";
import { buildZipArchive, type ZipEntryInput } from "@/lib/zip-builder";

export const dynamic = "force-dynamic";

const UPLOADS_ROOT = path.resolve(process.cwd(), "storage", "uploads");

function resolveSafeUploadPath(deviceId: string, eventId: string): string | null {
  try {
    const safeDevice = sanitizeIdentifier(deviceId);
    const safeEvent = sanitizeIdentifier(eventId);
    const deviceDir = path.resolve(UPLOADS_ROOT, safeDevice);
    if (!deviceDir.startsWith(UPLOADS_ROOT + path.sep)) return null;

    for (const ext of ["jpg", "jpeg", "png", "webp"]) {
      const candidate = path.resolve(deviceDir, `${safeEvent}.${ext}`);
      if (candidate.startsWith(deviceDir + path.sep) && fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = requireRole(request, ["administrator", "operator", "viewer"]);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const rawDeviceId = searchParams.get("deviceId");
    const rawEventId = searchParams.get("eventId");

    let deviceId: string | undefined;
    let eventId: string | undefined;

    if (rawDeviceId && rawDeviceId.trim() !== "") {
      try {
        deviceId = sanitizeIdentifier(rawDeviceId);
      } catch {
        return NextResponse.json({ error: "InvalidDeviceId", message: "Invalid deviceId format" }, { status: 400 });
      }
    }

    if (rawEventId && rawEventId.trim() !== "") {
      try {
        eventId = sanitizeIdentifier(rawEventId);
      } catch {
        return NextResponse.json({ error: "InvalidEventId", message: "Invalid eventId format" }, { status: 400 });
      }
    }

    const parsedLimit = parseInt(searchParams.get("limit") || "25", 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;

    let events: MotionEvent[] = [];
    if (eventId) {
      const single = await EventService.getEventById(eventId);
      if (single && (!deviceId || single.deviceId === deviceId)) {
        events = [single];
      }
    } else {
      events = await EventService.getEvents({ deviceId, limit });
    }

    const zipEntries: ZipEntryInput[] = [];
    const manifest: Array<Record<string, unknown>> = [];

    for (const ev of events) {
      const localPath = resolveSafeUploadPath(ev.deviceId, ev.eventId);
      let fileIncluded = false;
      if (localPath) {
        const bytes = fs.readFileSync(localPath);
        const filename = `${sanitizeIdentifier(ev.deviceId)}/${path.basename(localPath)}`;
        zipEntries.push({ name: filename, data: bytes });
        fileIncluded = true;
      }

      manifest.push({
        eventId: ev.eventId,
        deviceId: ev.deviceId,
        timestamp: ev.timestamp,
        motionDetected: ev.motionDetected,
        temperatureAtCapture: ev.temperatureAtCapture,
        humidityAtCapture: ev.humidityAtCapture,
        detections: ev.detections,
        imageIncluded: fileIncluded,
      });
    }

    zipEntries.unshift({
      name: "manifest.json",
      data: Buffer.from(JSON.stringify({ exportedAt: new Date().toISOString(), count: events.length, events: manifest }, null, 2), "utf8"),
    });

    const zipBuffer = buildZipArchive(zipEntries);

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="watch-snapshots${deviceId ? `-${deviceId}` : ""}.zip"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[API /events/export] Error:", error);
    return NextResponse.json({ error: "Failed to export snapshot ZIP" }, { status: 500 });
  }
}
