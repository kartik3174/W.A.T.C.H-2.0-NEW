import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

interface SessionPayload {
  uid: string;
  email: string;
  role: "administrator" | "operator" | "viewer";
  displayName: string;
  exp: number;
}

const INSECURE_DEFAULT_SECRETS = new Set([
  "watch-session-secret-change-in-production-salt-9812739",
  "your_secure_session_secret_for_cookie_signing_replace_in_production",
]);

function getEdgeSessionSecret(): { secret: string | null; configError: boolean } {
  const secret = (process.env.SESSION_SECRET || "").trim();
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction) {
    if (!secret || INSECURE_DEFAULT_SECRETS.has(secret) || secret.length < 32) {
      return { secret: null, configError: true };
    }
    return { secret, configError: false };
  }

  return {
    secret: secret || "watch-session-secret-change-in-production-salt-9812739",
    configError: false,
  };
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

/**
 * Cryptographic HMAC-SHA256 signature verification in Next.js Middleware.
 * Compatible with Edge and Node runtimes via standard Web Crypto API.
 */
async function getValidatedSession(
  request: NextRequest
): Promise<{ session: SessionPayload | null; configError?: boolean }> {
  const { secret, configError } = getEdgeSessionSecret();
  if (configError || !secret) {
    return { session: null, configError: true };
  }

  const sessionCookie = request.cookies.get("watch_session");
  if (!sessionCookie || !sessionCookie.value) {
    return { session: null };
  }

  const token = sessionCookie.value;
  const parts = token.split(".");
  if (parts.length !== 2) return { session: null };
  const [payloadStr, signature] = parts;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );

    const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadStr));
    const uint8 = new Uint8Array(sigBuffer);
    let binary = "";
    for (let i = 0; i < uint8.byteLength; i++) {
      binary += String.fromCharCode(uint8[i]);
    }
    const expectedSig = btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    if (!constantTimeEqualStrings(signature, expectedSig)) {
      return { session: null }; // Forged signature
    }

    // Decode base64url payload
    let base64 = payloadStr.replace(/-/g, "+").replace(/_/g, "/");
    while (base64.length % 4) {
      base64 += "=";
    }
    const jsonStr = atob(base64);
    const payload = JSON.parse(jsonStr) as SessionPayload;

    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now) {
      return { session: null }; // Expired session
    }

    if (!payload.uid || !payload.email || !payload.role) {
      return { session: null };
    }

    return { session: payload };
  } catch {
    return { session: null };
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Allow public static assets and auth routes
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/images") ||
    pathname.startsWith("/api/auth") ||
    pathname === "/api/health" ||
    pathname === "/favicon.ico" ||
    pathname === "/login"
  ) {
    return NextResponse.next();
  }

  // 2. Allow device hardware ingestion routes (strictly authenticated via X-Device-Token in route handlers)
  if (
    pathname.startsWith("/api/devices/register") ||
    pathname.startsWith("/api/devices/heartbeat") ||
    pathname.startsWith("/api/sensors/ingest") ||
    pathname.startsWith("/api/events/motion") ||
    pathname.startsWith("/api/images/upload") ||
    pathname.startsWith("/api/usb/ingest")
  ) {
    return NextResponse.next();
  }

  // 3. User APIs: check session cookie and enforce authentication & authorization
  if (pathname.startsWith("/api/")) {
    const { session, configError } = await getValidatedSession(request);
    if (configError) {
      return NextResponse.json(
        { error: "ConfigurationError", message: "Server session configuration is invalid." },
        { status: 500 }
      );
    }
    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized", message: "User authentication required. Please sign in to W.A.T.C.H." },
        { status: 401 }
      );
    }

    // Enforce administrative privileges on admin routes
    if (pathname.startsWith("/api/admin/") && session.role !== "administrator") {
      return NextResponse.json(
        { error: "Forbidden", message: "Administrator role required for this operation." },
        { status: 403 }
      );
    }

    return NextResponse.next();
  }

  // 4. Protected UI Pages: Redirect unauthenticated users to /login (fail closed on prod config error)
  const { session, configError } = await getValidatedSession(request);
  if (configError) {
    return NextResponse.json(
      { error: "ConfigurationError", message: "Server session configuration is invalid." },
      { status: 500 }
    );
  }
  if (!session) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/" && pathname !== "/dashboard") {
      loginUrl.searchParams.set("from", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  // Restrict admin dashboard pages to administrator role
  if (pathname.startsWith("/admin") && session.role !== "administrator") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
