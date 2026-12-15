import { NextRequest, NextResponse } from "next/server";
import http from "node:http";
import { parseIPv4, isPrivateSubnet } from "@/lib/ssrf";
import { requireRole } from "@/lib/auth-service";
import { DeviceService } from "@/lib/device-service";
import { checkRateLimit, getClientIp } from "@/lib/rate-limiter";

export const dynamic = "force-dynamic";

const ALLOWED_STREAM_PORT = 81;
const MAX_STREAM_BYTES = 250 * 1024 * 1024; // 250 MB per proxy session
const MAX_STREAM_DURATION_MS = 15 * 60 * 1000; // 15 minutes max duration

/**
 * High-performance raw streaming MJPEG camera proxy.
 * Uses node:http and TransformStream to pipe live multipart frames
 * with RBAC authentication, registered-device IP allowlisting,
 * strict port 81 enforcement, rate limiting, and resource caps.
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

    const rateKey = auth.session.uid || getClientIp(request);
    const rateCheck = checkRateLimit(rateKey, {
      maxRequests: 30,
      windowSeconds: 60,
      prefix: "camera_stream",
    });
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: "TooManyRequests",
          message: `Stream rate limit exceeded. Retry in ${rateCheck.resetSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const targetIp = searchParams.get("ip");
    const portParam = searchParams.get("port");

    if (!targetIp) {
      return NextResponse.json(
        { error: "InvalidTarget", message: "Query parameter 'ip' is required." },
        { status: 400 }
      );
    }

    if (portParam !== null && portParam !== "" && parseInt(portParam, 10) !== ALLOWED_STREAM_PORT) {
      return NextResponse.json(
        { error: "InvalidPort", message: `Camera stream port is restricted to ${ALLOWED_STREAM_PORT}.` },
        { status: 400 }
      );
    }

    const parsed = parseIPv4(targetIp);
    if (!parsed.valid || !parsed.ip || (parsed.port !== 80 && parsed.port !== ALLOWED_STREAM_PORT)) {
      return NextResponse.json(
        { error: "Invalid target IP address", ip: targetIp },
        { status: 400 }
      );
    }

    const cleanHost = parsed.ip.split(":")[0];

    // Verify target IP matches a registered non-demo hardware device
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
          message: "Private subnet camera streaming is disabled in cloud hosting topology.",
        },
        { status: 403 }
      );
    }

    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();

    return await new Promise<Response>((resolve) => {
      let isResolved = false;
      let totalBytes = 0;
      let maxDurationTimer: NodeJS.Timeout | null = null;

      const cleanupStream = () => {
        if (maxDurationTimer) {
          clearTimeout(maxDurationTimer);
          maxDurationTimer = null;
        }
      };

      const deviceToken = process.env.API_DEVICE_TOKEN || "";
      const upstreamHeaders: Record<string, string> = {};
      if (deviceToken) {
        upstreamHeaders["X-Device-Token"] = deviceToken;
      }

      const upstreamReq = http.get(
        `http://${cleanHost}:${ALLOWED_STREAM_PORT}/stream`,
        {
          timeout: 12000,
          headers: upstreamHeaders,
        },
        (upstreamRes) => {
          if (upstreamRes.statusCode !== 200) {
            upstreamRes.resume();
            cleanupStream();
            if (!isResolved) {
              isResolved = true;
              resolve(
                NextResponse.json(
                  {
                    error: "StreamUnavailable",
                    status: upstreamRes.statusCode,
                    message: `ESP32 returned HTTP ${upstreamRes.statusCode}`,
                  },
                  { status: 502 }
                )
              );
            }
            return;
          }

          const contentType =
            upstreamRes.headers["content-type"] ||
            "multipart/x-mixed-replace; boundary=123456789000000000000987654321";

          if (!isResolved) {
            isResolved = true;
            maxDurationTimer = setTimeout(() => {
              upstreamReq.destroy();
              writer.close().catch(() => {});
            }, MAX_STREAM_DURATION_MS);

            resolve(
              new Response(readable, {
                status: 200,
                headers: {
                  "Content-Type": contentType,
                  "Cache-Control": "no-cache, no-store, must-revalidate",
                  "Pragma": "no-cache",
                  "Connection": "keep-alive",
                  "X-Content-Type-Options": "nosniff",
                },
              })
            );
          }

          upstreamRes.on("data", async (chunk: Buffer) => {
            totalBytes += chunk.length;
            if (totalBytes > MAX_STREAM_BYTES) {
              cleanupStream();
              upstreamReq.destroy();
              writer.close().catch(() => {});
              return;
            }
            try {
              await writer.write(new Uint8Array(chunk));
            } catch {
              cleanupStream();
              upstreamReq.destroy();
            }
          });

          upstreamRes.on("end", () => {
            cleanupStream();
            writer.close().catch(() => {});
          });

          upstreamRes.on("close", () => {
            cleanupStream();
            writer.close().catch(() => {});
          });

          upstreamRes.on("error", () => {
            cleanupStream();
            writer.abort().catch(() => {});
          });
        }
      );

      // Immediately abort upstream connection to ESP32 when downstream browser disconnects
      if (request.signal) {
        if (request.signal.aborted) {
          cleanupStream();
          upstreamReq.destroy();
          writer.abort().catch(() => {});
        } else {
          request.signal.addEventListener(
            "abort",
            () => {
              cleanupStream();
              upstreamReq.destroy();
              writer.abort().catch(() => {});
            },
            { once: true }
          );
        }
      }

      upstreamReq.on("error", (err) => {
        cleanupStream();
        if (!isResolved) {
          isResolved = true;
          resolve(
            NextResponse.json(
              {
                error: "StreamConnectionFailed",
                message: `Unable to reach camera at http://${cleanHost}:${ALLOWED_STREAM_PORT}/stream: ${err.message}`,
              },
              { status: 502 }
            )
          );
        }
      });

      upstreamReq.on("timeout", () => {
        cleanupStream();
        upstreamReq.destroy();
        if (!isResolved) {
          isResolved = true;
          resolve(
            NextResponse.json(
              {
                error: "StreamTimeout",
                message: `ESP32 camera at ${cleanHost}:${ALLOWED_STREAM_PORT} timed out after 12s.`,
              },
              { status: 504 }
            )
          );
        }
      });
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      { error: "StreamProxyError", message: msg },
      { status: 500 }
    );
  }
}
