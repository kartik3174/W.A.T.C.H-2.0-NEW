import { NextResponse } from "next/server";
import { AuthService, checkLoginRateLimit, recordFailedLogin, resetLoginRateLimit } from "@/lib/auth-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const clientIp = request.headers.get("x-forwarded-for") || "local-client";
    const body = await request.json();
    const { email, password } = body;

    if (!email || !password || typeof email !== "string" || typeof password !== "string") {
      return NextResponse.json(
        { error: "InvalidInput", message: "Email and password are required." },
        { status: 400 }
      );
    }

    const rateLimitKey = `${clientIp}:${email.toLowerCase().trim()}`;
    const rateCheck = checkLoginRateLimit(rateLimitKey);

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: "TooManyRequests",
          message: `Too many failed login attempts. Please wait ${rateCheck.retryAfterSeconds} seconds before trying again.`,
        },
        { status: 429 }
      );
    }

    try {
      const { sessionToken, user } = await AuthService.authenticateUser(email, password);
      resetLoginRateLimit(rateLimitKey);

      const isProduction = process.env.NODE_ENV === "production";
      const response = NextResponse.json(
        {
          success: true,
          message: "Authentication successful.",
          user: {
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
            role: user.role,
          },
        },
        { status: 200 }
      );

      // Set secure HttpOnly session cookie
      response.cookies.set({
        name: "watch_session",
        value: sessionToken,
        httpOnly: true,
        path: "/",
        sameSite: "lax",
        secure: isProduction,
        maxAge: 43200, // 12 hours
      });

      return response;
    } catch (authError: any) {
      recordFailedLogin(rateLimitKey);
      // Generic error message to prevent user enumeration
      return NextResponse.json(
        {
          error: "Unauthorized",
          message: authError.message || "Invalid credentials or unauthorized account.",
        },
        { status: 401 }
      );
    }
  } catch (err: any) {
    return NextResponse.json(
      { error: "ServerError", message: "An unexpected error occurred during authentication." },
      { status: 500 }
    );
  }
}
