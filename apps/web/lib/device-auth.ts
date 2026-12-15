
import { NextResponse } from "next/server";
import crypto from "crypto";

/**
 * Returns the configured device authentication token.
 * No insecure fallback or default secret is permitted.
 */
export function getExpectedDeviceToken(): string {
  return (process.env.API_DEVICE_TOKEN || "").trim();
}

export interface AuthResult {
  authorized: boolean;
  error?: string;
  status?: number;
}

/**
 * Constant-time comparison of two non-empty tokens.
 */
function timingSafeCompare(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");

    if (bufA.length === 0 || bufA.length !== bufB.length) {
      return false;
    }

    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Extracts a device token from supported authentication headers.
 */
function extractDeviceToken(request: Request): string | null {
  const headerToken = request.headers
    .get("x-device-token")
    ?.trim();

  if (headerToken) {
    return headerToken;
  }

  const authHeader = request.headers.get("authorization") || "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);

  return bearerMatch?.[1]?.trim() || null;
}

/**
 * Validates device credentials against the server configuration.
 */
export function validateDeviceToken(
  request: Request,
  expectedOverride?: string
): AuthResult {
  const token = extractDeviceToken(request);

  const expectedToken = (
    expectedOverride || getExpectedDeviceToken()
  ).trim();

  // Server configuration must contain a valid token.
  if (!expectedToken) {
    console.error(
      "[DEVICE AUTH] API_DEVICE_TOKEN is missing on the server."
    );

    return {
      authorized: false,
      error: "API_DEVICE_TOKEN is not configured on the server.",
      status: 500,
    };
  }

  // Reject requests without credentials.
  if (!token) {
    return {
      authorized: false,
      error: "Missing X-Device-Token or Authorization Bearer header.",
      status: 401,
    };
  }

  // Compare credentials securely.
  const authorized = timingSafeCompare(token, expectedToken);

  // Safe diagnostics: never print token contents.
  if (process.env.NODE_ENV === "development") {
    console.info("[DEVICE AUTH] Authentication diagnostic:", {
      receivedTokenLength: token.length,
      expectedTokenLength: expectedToken.length,
      authorized,
    });
  }

  if (!authorized) {
    return {
      authorized: false,
      error: "Invalid device credentials.",
      status: 401,
    };
  }

  return {
    authorized: true,
  };
}

/**
 * Enforces device authentication on Next.js API routes.
 * Returns an error response when unauthorized, otherwise null.
 */
export function enforceDeviceAuth(
  request: Request,
  expectedOverride?: string
): NextResponse | null {
  const result = validateDeviceToken(request, expectedOverride);

  if (!result.authorized) {
    return NextResponse.json(
      {
        error:
          result.status === 500
            ? "ConfigurationError"
            : "Unauthorized",
        message: result.error,
      },
      {
        status: result.status || 401,
      }
    );
  }

  return null;
}
