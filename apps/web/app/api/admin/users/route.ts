import { NextResponse } from "next/server";
import { AuthService, getSessionFromRequest, isStrongPassword, UserRole } from "@/lib/auth-service";

export const dynamic = "force-dynamic";

function checkAdminAuth(request: Request): { authorized: boolean; status: number; error: string; session?: any } {
  const session = getSessionFromRequest(request);
  if (!session) {
    return {
      authorized: false,
      status: 401,
      error: "Authentication required. Please sign in to W.A.T.C.H.",
    };
  }
  if (session.role !== "administrator") {
    return {
      authorized: false,
      status: 403,
      error: "Only system administrators can access user management.",
    };
  }
  return { authorized: true, status: 200, error: "", session };
}

export async function GET(request: Request) {
  const auth = checkAdminAuth(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error }, { status: auth.status });
  }

  try {
    const users = await AuthService.listAuthorizedUsers();
    return NextResponse.json({ success: true, users });
  } catch (error: any) {
    return NextResponse.json({ error: "InternalError", message: "Failed to list users." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = checkAdminAuth(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error }, { status: auth.status });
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

    const strength = isStrongPassword(password);
    if (!strength.valid) {
      return NextResponse.json(
        { error: "WeakPassword", message: strength.error || "Password does not meet complexity requirements." },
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
  const auth = checkAdminAuth(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error }, { status: auth.status });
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
    if (email.toLowerCase() === auth.session.email.toLowerCase() && disabled) {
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
