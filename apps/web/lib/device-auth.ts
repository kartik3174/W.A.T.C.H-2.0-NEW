import { NextResponse } from "next/server";
import crypto from "crypto";

export function getExpectedDeviceToken(): string {
  // Never fall back to an insecure default secret
  return process.env.API_DEVICE_TOKEN || "";
}

export interface AuthResult {
  authorized: boolean;
  error?: string;
  status?: number;
}

/**
 * Constant-time string comparison to prevent timing attacks.
 */
function timingSafeCompare(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) {
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Validates device credentials from HTTP headers against the configured server device token.
 */
export function validateDeviceToken(request: Request, expectedOverride?: string): AuthResult {
  const headerToken = request.headers.get("x-device-token");
  const authHeader = request.headers.get("authorization");

  let bearerToken: string | null = null;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    bearerToken = authHeader.substring(7).trim();
  }

  const token = headerToken || bearerToken;
  const expectedToken = expectedOverride || getExpectedDeviceToken();

  // Fail securely if the server does not have API_DEVICE_TOKEN configured
  if (!expectedToken) {
    return {
      authorized: false,
      error: "Device ingestion unavailable: API_DEVICE_TOKEN is not configured on the server. Rejecting requests.",
      status: 500,
    };
  }

  if (!token) {
    return {
      authorized: false,
      error: "Authentication failed: Missing X-Device-Token or Authorization Bearer header.",
      status: 401,
    };
  }

  if (!timingSafeCompare(token, expectedToken)) {
    return {
      authorized: false,
      error: "Authentication failed: Invalid device credentials.",
      status: 401,
    };
  }

  return { authorized: true };
}

/**
 * Enforces device authentication on Next.js API routes.
 * Returns a 401 or 500 NextResponse if unauthorized, or null if authorized.
 */
export function enforceDeviceAuth(request: Request, expectedOverride?: string): NextResponse | null {
  const result = validateDeviceToken(request, expectedOverride);
  if (!result.authorized) {
    return NextResponse.json(
      {
        error: result.status === 500 ? "ConfigurationError" : "Unauthorized",
        message: result.error,
      },
      { status: result.status || 401 }
    );
  }
  return null;
}
