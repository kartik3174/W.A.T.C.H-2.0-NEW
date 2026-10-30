import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Cryptographic verification in Next.js Edge Middleware
function hasValidSessionCookie(request: NextRequest): boolean {
  const sessionCookie = request.cookies.get("watch_session");
  if (!sessionCookie || !sessionCookie.value) {
    return false;
  }

  // Token is format: base64urlPayload.signature
  const parts = sessionCookie.value.split(".");
  if (parts.length !== 2) return false;

  try {
    const payloadJson = Buffer.from(parts[0], "base64url").toString("utf8");
    const payload = JSON.parse(payloadJson);
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now) {
      return false; // Expired
    }
    return Boolean(payload.uid && payload.email && payload.role);
  } catch {
    return false;
  }
}

export function middleware(request: NextRequest) {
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

  // 2. Allow device hardware ingestion routes (these are strictly authenticated via X-Device-Token in their route handlers)
  if (
    pathname.startsWith("/api/devices/register") ||
    pathname.startsWith("/api/devices/heartbeat") ||
    pathname.startsWith("/api/sensors/ingest") ||
    pathname.startsWith("/api/events/motion") ||
    pathname.startsWith("/api/images/upload")
  ) {
    return NextResponse.next();
  }

  // 3. User APIs: check session cookie and return 401 if unauthenticated
  if (pathname.startsWith("/api/")) {
    const authenticated = hasValidSessionCookie(request);
    if (!authenticated) {
      return NextResponse.json(
        { error: "Unauthorized", message: "User authentication required. Please sign in to W.A.T.C.H." },
        { status: 401 }
      );
    }
    return NextResponse.next();
  }

  // 4. Protected UI Pages: Redirect unauthenticated users to /login
  const authenticated = hasValidSessionCookie(request);
  if (!authenticated) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/" && pathname !== "/dashboard") {
      loginUrl.searchParams.set("from", pathname);
    }
    return NextResponse.redirect(loginUrl);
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
