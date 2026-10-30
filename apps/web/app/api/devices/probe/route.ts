import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Validates and parses an IPv4 string.
 * Returns { valid: true, octets: [n, n, n, n], port?: number } or { valid: false }.
 */
function parseIPv4(target: string): { valid: boolean; ip?: string; port?: number; error?: string } {
  // Strip any leading protocol or trailing slashes
  const clean = target.replace(/^https?:\/\//i, "").replace(/\/.*$/, "").trim();

  // Strict regex: 4 numeric octets and optional port
  const match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/);
  if (!match) {
    return { valid: false, error: "Target must be a valid numeric IPv4 address (hostnames and URLs are forbidden)." };
  }

  const octets = [parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10), parseInt(match[4], 10)];
  for (const oct of octets) {
    if (oct < 0 || oct > 255) {
      return { valid: false, error: "IPv4 octets must be in the range 0-255." };
    }
  }

  let port = 80;
  if (match[5]) {
    port = parseInt(match[5], 10);
    if (port < 1 || port > 65535) {
      return { valid: false, error: "Port must be in the range 1-65535." };
    }
  }

  // SSRF Protection: Block dangerous IP spaces
  // 1. Loopback addresses (127.0.0.0/8)
  if (octets[0] === 127) {
    return { valid: false, error: "Probing loopback addresses (127.0.0.0/8) is strictly forbidden." };
  }

  // 2. Cloud Instance Metadata and Link-Local (169.254.0.0/16) - covers 169.254.169.254 (AWS, GCP, Azure, OpenStack)
  if (octets[0] === 169 && octets[1] === 254) {
    return { valid: false, error: "Probing link-local and cloud metadata services (169.254.0.0/16) is strictly forbidden." };
  }

  // 3. Zero network (0.0.0.0/8)
  if (octets[0] === 0) {
    return { valid: false, error: "Probing zero network addresses is strictly forbidden." };
  }

  // 4. Multicast (224.0.0.0/4) and Broadcast (255.255.255.255)
  if (octets[0] >= 224) {
    return { valid: false, error: "Probing multicast or broadcast addresses is strictly forbidden." };
  }

  const ipStr = `${octets[0]}.${octets[1]}.${octets[2]}.${octets[3]}`;
  return { valid: true, ip: port === 80 ? ipStr : `${ipStr}:${port}`, port };
}

function isPrivateSubnet(ip: string): boolean {
  return (
    /^192\.168\./.test(ip) ||
    /^10\./.test(ip) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)
  );
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawIp = searchParams.get("ip");

    if (!rawIp) {
      return NextResponse.json(
        { error: "Query parameter 'ip' is required" },
        { status: 400 }
      );
    }

    // SSRF Validation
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

    // Cloud vs LAN topological boundary check:
    // A cloud-hosted server cannot connect to an RFC-1918 private IP on the user's local network.
    const isCloudHost = Boolean(process.env.VERCEL || process.env.AWS_REGION || process.env.K_SERVICE);
    if (isCloudHost && isPrivateSubnet(cleanIp)) {
      return NextResponse.json({
        reachable: false,
        ip: cleanIp,
        cloudTopologyNotice: true,
        message: `Cloud server cannot scan private local Wi-Fi subnet (${cleanIp}). Probe directly from client browser on the local network or configure the ESP32-CAM to push outbound registration to /api/devices/register.`,
      });
    }

    // Attempt HTTP connection strictly to /status endpoint with short timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500); // 2.5s timeout

    const targetUrl = `http://${cleanIp}/status`;

    const res = await fetch(targetUrl, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
      },
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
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
      message: `ESP32-CAM responded with HTTP ${res.status}`,
    });
  } catch (error: any) {
    return NextResponse.json({
      reachable: false,
      message:
        error?.name === "AbortError"
          ? "Connection timed out. Verify device is powered and connected to the same Wi-Fi network."
          : `Could not reach ESP32-CAM at this IP: ${error?.message || "Network error"}`,
    });
  }
}
