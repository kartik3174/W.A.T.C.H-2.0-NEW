import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth-service";
import { checkRateLimit, getClientIp } from "@/lib/rate-limiter";
import { parseIPv4, isPrivateSubnet } from "@/lib/ssrf";

export const dynamic = "force-dynamic";

const MAX_PROBE_RESPONSE_BYTES = 64 * 1024; // 64 KB maximum response size

export async function GET(request: Request) {
  try {
    // 1. Enforce RBAC: Probing hardware devices requires operator or administrator privilege
    const auth = requireRole(request, ["administrator", "operator"]);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    // 2. Rate Limiting: Limit probe requests (15 requests per minute per IP)
    const clientIp = getClientIp(request);
    const rateCheck = checkRateLimit(clientIp, {
      maxRequests: 15,
      windowSeconds: 60,
      prefix: "probe_scan",
    });

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          reachable: false,
          error: "TooManyRequests",
          message: `Device probe rate limit exceeded. Retry in ${rateCheck.resetSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const rawIp = searchParams.get("ip");

    if (!rawIp) {
      return NextResponse.json(
        { error: "Query parameter 'ip' is required" },
        { status: 400 }
      );
    }

    // 3. Strict SSRF Target Validation
    const parsed = parseIPv4(rawIp);
    if (!parsed.valid || !parsed.ip) {
      return NextResponse.json(
        {
          reachable: false,
          error: "ForbiddenTarget",
          message: parsed.error || "Invalid target IP address.",
        },
        { status: 400 }
      );
    }

    const cleanIp = parsed.ip;

    // 4. Cloud vs LAN topological boundary and production VPC protection
    const isCloudHost = Boolean(process.env.VERCEL || process.env.AWS_REGION || process.env.K_SERVICE);
    const isProduction = process.env.NODE_ENV === "production";
    const allowPrivateProbe = process.env.ALLOW_PRIVATE_NETWORK_PROBE === "true";

    if ((isCloudHost || (isProduction && !allowPrivateProbe)) && isPrivateSubnet(cleanIp)) {
      return NextResponse.json({
        reachable: false,
        ip: cleanIp,
        cloudTopologyNotice: true,
        message: `Scanning private network subnets (${cleanIp}) is disabled in this environment. Configure the device to push outbound heartbeats or enable ALLOW_PRIVATE_NETWORK_PROBE for dedicated local gateways.`,
      });
    }

    // 5. Connect strictly to /status endpoint with short timeout & reject redirects
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500); // 2.5s timeout

    const targetUrl = `http://${cleanIp}/status`;

    const res = await fetch(targetUrl, {
      method: "GET",
      signal: controller.signal,
      redirect: "error", // Prevent redirect-based SSRF bypass!
      headers: {
        Accept: "application/json",
      },
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const text = await res.text();
      if (text.length > MAX_PROBE_RESPONSE_BYTES) {
        return NextResponse.json({
          reachable: false,
          ip: cleanIp,
          error: "ResponseTooLarge",
          message: "Device response exceeded maximum allowed payload size.",
        });
      }

      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text.slice(0, 500) };
      }

      return NextResponse.json({
        reachable: true,
        ip: cleanIp,
        status: 200,
        deviceData: data,
      });
    }

    return NextResponse.json({
      reachable: false,
      ip: cleanIp,
      status: res.status,
      message: `Device responded with HTTP ${res.status}`,
    });
  } catch (error: any) {
    const isAbort = error?.name === "AbortError";
    const isRedirect = error?.message?.includes("redirect");

    return NextResponse.json({
      reachable: false,
      message: isRedirect
        ? "Probing destination attempted an unauthorized redirect. Connection aborted."
        : isAbort
        ? "Connection timed out. Verify device is powered and connected to the expected network."
        : "Could not reach IoT device at specified IP.",
    });
  }
}
