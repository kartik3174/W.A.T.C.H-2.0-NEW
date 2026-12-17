import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-service";
import { AlertService } from "@/lib/alert-service";

export const dynamic = "force-dynamic";

const UpdateAlertSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  minConfidence: z.number().min(0).max(1).optional(),
  allowedSpecies: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  webhookUrl: z.string().max(512).optional(),
});

export async function GET(request: NextRequest) {
  const auth = requireRole(request, ["administrator", "operator", "viewer"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
      { status: auth.status }
    );
  }

  return NextResponse.json({ settings: AlertService.getPublicExternalSettings() });
}

export async function PUT(request: NextRequest) {
  const auth = requireRole(request, ["administrator", "operator"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
      { status: auth.status }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "BadRequest", message: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = UpdateAlertSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "ValidationError", message: parsed.error.issues[0]?.message || "Invalid settings" },
      { status: 400 }
    );
  }

  const res = AlertService.updateExternalConfig(parsed.data);
  if (!res.ok) {
    return NextResponse.json(
      { error: "InvalidWebhookUrl", message: res.error || "Webhook URL failed SSRF validation" },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    settings: AlertService.getPublicExternalSettings(),
  });
}

