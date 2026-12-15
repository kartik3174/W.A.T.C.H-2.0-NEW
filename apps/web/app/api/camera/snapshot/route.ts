import { NextRequest, NextResponse } from "next/server";
import http from "node:http";
import { z } from "zod";
import { parseIPv4, isPrivateSubnet } from "@/lib/ssrf";
import { DeviceService } from "@/lib/device-service";
import { EventService } from "@/lib/event-service";
import { SensorService } from "@/lib/sensor-service";
import { getExpectedDeviceToken } from "@/lib/device-auth";
import { requireRole } from "@/lib/auth-service";
import { sanitizeIdentifier, validateImageMagicBytes, MAX_IMAGE_SIZE_BYTES } from "@/lib/storage-service";

export const dynamic = "force-dynamic";

const postSnapshotSchema = z.object({
  deviceId: z.string().min(1, "deviceId is required"),
  imageBase64: z.string().min(1, "imageBase64 is required"),
  temperature: z.number().nullable().optional(),
  humidity: z.number().nullable().optional(),
});

/**
 * Camera snapshot proxy route using node:http.
 * Securely proxies JPEG frames from a registered ESP32-CAM /capture endpoint
 * using server-side API_DEVICE_TOKEN authentication so credentials
 * are never exposed to the client browser.
 * When save=true is passed (administrator/operator only), permanently saves
 * the snapshot to StorageService and registers it in EventService.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = requireRole(request, ["administrator", "operator", "viewer"]);
    if (!auth.authorized || !auth.session) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const shouldSave = searchParams.get("save") === "true" || searchParams.get("persist") === "true";

    if (shouldSave && !["administrator", "operator"].includes(auth.session.role)) {
      return NextResponse.json(
        { error: "Forbidden", message: "Persisting snapshots requires administrator or operator role." },
        { status: 403 }
      );
    }

    const targetIp = searchParams.get("ip");
    if (!targetIp) {
      return NextResponse.json(
        { error: "Missing target IP address" },
        { status: 400 }
      );
    }

    const parsed = parseIPv4(targetIp);
    if (!parsed.valid || !parsed.ip || parsed.port !== 80) {
      return NextResponse.json(
        { error: "Invalid target IP address", ip: targetIp },
        { status: 400 }
      );
    }

    const cleanHost = parsed.ip.split(":")[0];

    // Verify target IP belongs to a registered hardware device (prevents SSRF & token exfiltration)
    const registeredDevices = await DeviceService.getAllDevices({ demoOverride: false });
    const matchedDevice = registeredDevices.find((d) => {
      if (d.isDemo || !d.ipAddress) return false;
      const devParsed = parseIPv4(d.ipAddress);
      return devParsed.valid && devParsed.ip?.split(":")[0] === cleanHost;
    });

    if (!matchedDevice) {
      return NextResponse.json(
        {
          error: "UnregisteredTarget",
          message: "Target IP does not match any registered hardware device.",
        },
        { status: 403 }
      );
    }

    const isCloudHost = Boolean(process.env.VERCEL || process.env.AWS_REGION || process.env.K_SERVICE);
    const allowPrivateProbe = process.env.ALLOW_PRIVATE_NETWORK_PROBE === "true";
    if (isCloudHost && !allowPrivateProbe && isPrivateSubnet(cleanHost)) {
      return NextResponse.json(
        {
          error: "ForbiddenTopology",
          message: "Private subnet camera capture is disabled in cloud hosting topology.",
        },
        { status: 403 }
      );
    }

    const rawDeviceId = searchParams.get("deviceId") || matchedDevice.deviceId;
    let safeDeviceId = matchedDevice.deviceId;
    try {
      safeDeviceId = sanitizeIdentifier(rawDeviceId);
    } catch (err: unknown) {
      return NextResponse.json(
        { error: "Invalid deviceId", message: err instanceof Error ? err.message : "Invalid deviceId" },
        { status: 400 }
      );
    }

    const deviceToken = getExpectedDeviceToken();
    if (!deviceToken) {
      return NextResponse.json(
        { error: "ServerConfigurationError", message: "API_DEVICE_TOKEN is not configured on the server." },
        { status: 500 }
      );
    }

    return await new Promise<Response>((resolve) => {
      let isResolved = false;
      let receivedBytes = 0;
      const chunks: Buffer[] = [];

      const req = http.request(
        {
          hostname: cleanHost,
          port: 80,
          path: "/capture",
          method: "GET",
          headers: {
            "X-Device-Token": deviceToken,
            Connection: "close",
          },
          timeout: 15000,
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            if (!isResolved) {
              isResolved = true;
              resolve(
                NextResponse.json(
                  { error: "CameraUnavailable", status: res.statusCode },
                  { status: 502 }
                )
              );
            }
            return;
          }

          res.on("data", (chunk: Buffer) => {
            receivedBytes += chunk.length;
            if (receivedBytes > MAX_IMAGE_SIZE_BYTES) {
              req.destroy();
              if (!isResolved) {
                isResolved = true;
                resolve(
                  NextResponse.json(
                    { error: "PayloadTooLarge", message: "Camera frame exceeded maximum allowed size." },
                    { status: 502 }
                  )
                );
              }
              return;
            }
            chunks.push(chunk);
          });

          res.on("end", async () => {
            if (!isResolved) {
              isResolved = true;
              const buffer = Buffer.concat(chunks);

              let permanentUrl: string | null = null;
              let createdEvent = null;

              if (shouldSave) {
                const magic = validateImageMagicBytes(buffer);
                if (!magic.valid) {
                  resolve(
                    NextResponse.json(
                      { error: "InvalidImageFrame", message: magic.error },
                      { status: 502 }
                    )
                  );
                  return;
                }

                try {
                  let temp: number | null = null;
                  let hum: number | null = null;
                  try {
                    const latest = await SensorService.getLatestReading(safeDeviceId);
                    if (latest && latest.isValid) {
                      temp = latest.temperature;
                      hum = latest.humidity;
                    }
                  } catch {}

                  createdEvent = await EventService.saveManualSnapshot({
                    deviceId: safeDeviceId,
                    imageBuffer: buffer,
                    temperature: temp,
                    humidity: hum,
                  });

                  permanentUrl = createdEvent.imageUrl || null;
                } catch (saveErr) {
                  console.error("[API /camera/snapshot] Failed to persist snapshot:", saveErr);
                  resolve(
                    NextResponse.json(
                      { error: "StorageFailed", message: "Captured frame could not be persisted." },
                      { status: 500 }
                    )
                  );
                  return;
                }
              }

              const acceptHeader = request.headers.get("accept") || "";
              if (
                acceptHeader.includes("application/json") ||
                searchParams.get("format") === "json"
              ) {
                resolve(
                  NextResponse.json({
                    success: true,
                    deviceId: safeDeviceId,
                    eventId: createdEvent?.eventId,
                    imageUrl: permanentUrl,
                    event: createdEvent,
                  })
                );
                return;
              }

              const headers: Record<string, string> = {
                "Content-Type": "image/jpeg",
                "Content-Length": buffer.length.toString(),
                "Cache-Control": "no-store, no-cache, must-revalidate",
                "X-Content-Type-Options": "nosniff",
              };

              if (permanentUrl) {
                headers["X-Image-Url"] = permanentUrl;
              }
              if (createdEvent?.eventId) {
                headers["X-Event-Id"] = createdEvent.eventId;
              }

              resolve(
                new NextResponse(buffer, {
                  status: 200,
                  headers,
                })
              );
            }
          });
        }
      );

      req.on("error", (err) => {
        if (!isResolved) {
          isResolved = true;
          resolve(
            NextResponse.json(
              { error: "CameraError", message: err.message },
              { status: 504 }
            )
          );
        }
      });

      req.on("timeout", () => {
        req.destroy();
        if (!isResolved) {
          isResolved = true;
          resolve(
            NextResponse.json(
              { error: "CameraTimeout", message: `Camera timed out at ${parsed.ip}` },
              { status: 504 }
            )
          );
        }
      });

      req.end();
    });
  } catch (error) {
    console.error("[API /camera/snapshot] Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Authenticated user endpoint to permanently persist a snapshot captured from
 * the active browser stream canvas into the Image Gallery Vault.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = requireRole(request, ["administrator", "operator"]);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    const body = await request.json();
    const parsed = postSnapshotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 }
      );
    }

    let safeDeviceId: string;
    try {
      safeDeviceId = sanitizeIdentifier(parsed.data.deviceId);
    } catch (err: unknown) {
      return NextResponse.json(
        { error: "Invalid deviceId", message: err instanceof Error ? err.message : "Invalid deviceId" },
        { status: 400 }
      );
    }

    const cleanB64 = parsed.data.imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(cleanB64, "base64");

    if (buffer.length > MAX_IMAGE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "PayloadTooLarge", message: `Image exceeds ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB limit.` },
        { status: 413 }
      );
    }

    const magic = validateImageMagicBytes(buffer);
    if (!magic.valid) {
      return NextResponse.json(
        { error: "InvalidImageFormat", message: magic.error },
        { status: 400 }
      );
    }

    let temp = parsed.data.temperature ?? null;
    let hum = parsed.data.humidity ?? null;
    if (temp === null || hum === null) {
      try {
        const latest = await SensorService.getLatestReading(safeDeviceId);
        if (latest && latest.isValid) {
          if (temp === null) temp = latest.temperature;
          if (hum === null) hum = latest.humidity;
        }
      } catch {}
    }

    const createdEvent = await EventService.saveManualSnapshot({
      deviceId: safeDeviceId,
      imageBuffer: buffer,
      temperature: temp,
      humidity: hum,
    });

    return NextResponse.json(
      {
        success: true,
        deviceId: safeDeviceId,
        eventId: createdEvent.eventId,
        imageUrl: createdEvent.imageUrl,
        event: createdEvent,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[API /camera/snapshot POST] Error:", error);
    return NextResponse.json({ error: "Failed to save snapshot" }, { status: 500 });
  }
}

