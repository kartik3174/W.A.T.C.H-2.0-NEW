import { NextResponse } from "next/server";
import { AuthService, verifySessionToken, UserRole } from "@/lib/auth-service";

export const dynamic = "force-dynamic";

function getAdminSession(request: Request) {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/watch_session=([^;]+)/);
  const token = match ? match[1] : null;
  if (!token) return null;
  const session = verifySessionToken(token);
  if (!session || session.role !== "administrator") return null;
  return session;
}

export async function GET(request: Request) {
  const admin = getAdminSession(request);
  if (!admin) {
    return NextResponse.json(
      { error: "Forbidden", message: "Only system administrators can access user management." },
      { status: 403 }
    );
  }

  const users = await AuthService.listAuthorizedUsers();
  return NextResponse.json({ success: true, users });
}

export async function POST(request: Request) {
  const admin = getAdminSession(request);
  if (!admin) {
    return NextResponse.json(
      { error: "Forbidden", message: "Only system administrators can provision new accounts." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { email, displayName, role, password } = body;

    if (!email || !displayName || !role || !password) {
      return NextResponse.json(
        { error: "InvalidInput", message: "Missing required fields: email, displayName, role, password." },
        { status: 400 }
      );
    }

    if (!["administrator", "operator", "viewer"].includes(role)) {
      return NextResponse.json(
        { error: "InvalidRole", message: "Role must be 'administrator', 'operator', or 'viewer'." },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: "WeakPassword", message: "Password must be at least 8 characters long." },
        { status: 400 }
      );
    }

    const created = await AuthService.createAuthorizedUser({
      email,
      displayName,
      role: role as UserRole,
      passwordPlain: password,
    });

    return NextResponse.json({ success: true, user: created }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: "UserCreationFailed", message: error.message || "Failed to create user." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const admin = getAdminSession(request);
  if (!admin) {
    return NextResponse.json(
      { error: "Forbidden", message: "Only system administrators can modify accounts." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { email, disabled } = body;

    if (!email || typeof disabled !== "boolean") {
      return NextResponse.json(
        { error: "InvalidInput", message: "Fields 'email' and 'disabled' (boolean) are required." },
        { status: 400 }
      );
    }

    // Prevent administrator from disabling their own account
    if (email.toLowerCase() === admin.email.toLowerCase() && disabled) {
      return NextResponse.json(
        { error: "OperationForbidden", message: "You cannot disable your own administrator account." },
        { status: 400 }
      );
    }

    const success = await AuthService.setAccountDisabled(email, disabled);
    return NextResponse.json({ success, email, disabled });
  } catch (error: any) {
    return NextResponse.json(
      { error: "UpdateFailed", message: error.message || "Failed to update user." },
      { status: 500 }
    );
  }
}
