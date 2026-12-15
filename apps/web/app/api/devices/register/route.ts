
import { NextResponse } from "next/server";
import { z } from "zod";
import { DeviceService } from "@/lib/device-service";
import { enforceDeviceAuth } from "@/lib/device-auth";
import { requireRole } from "@/lib/auth-service";

import { sanitizeIdentifier } from "@/lib/storage-service";
import { parseIPv4 } from "@/lib/ssrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const registerSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(1, "deviceId is required")
    .refine((val) => {
      try {
        sanitizeIdentifier(val);
        return true;
      } catch {
        return false;
      }
    }, "deviceId must contain only alphanumeric characters, underscores, or hyphens (max 64 chars)."),
  deviceName: z.string().trim().max(64).optional(),
  ipAddress: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || parseIPv4(val).valid, "ipAddress must be a valid IPv4 address."),
  macAddress: z.string().trim().max(32).optional(),
  firmwareVersion: z.string().trim().max(32).optional(),

  capabilities: z
    .object({
      hasCamera: z.boolean().optional(),
      hasPIR: z.boolean().optional(),
      hasDHT11: z.boolean().optional(),
      hasMicroSD: z.boolean().optional(),
      supportsMjpegStream: z.boolean().optional(),
    })
    .optional(),

  metadata: z
    .object({
      firmwareVersion: z.string().max(32).optional(),
      hardwareModel: z.string().max(64).optional(),
      cameraSensor: z.string().max(32).optional(),
      flashLedPin: z.number().int().min(0).max(48).optional(),
      sdCardMounted: z.boolean().optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    // 1. Authenticate physical devices or authorized dashboard users.
    const deviceAuthError = enforceDeviceAuth(request);

    if (deviceAuthError) {
      const userAuth = requireRole(request, [
        "administrator",
        "operator",
      ]);

      if (!userAuth.authorized) {
        return deviceAuthError;
      }
    }

    // 2. Validate content type.
    const contentType = request.headers.get("content-type") || "";

    if (!contentType.toLowerCase().includes("application/json")) {
      return NextResponse.json(
        { success: false, error: "Content-Type must be application/json" },
        { status: 415 }
      );
    }

    // 3. Read and parse request body safely.
    const rawBody = await request.text();

    if (!rawBody.trim()) {
      return NextResponse.json(
        { success: false, error: "Request body is empty" },
        { status: 400 }
      );
    }

    let body: unknown;

    try {
      body = JSON.parse(rawBody);
    } catch {
      console.error(
        "[API /devices/register] Invalid JSON received:",
        JSON.stringify(rawBody.slice(0, 500))
      );

      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    // 4. Validate the registration payload.
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Validation failed",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    // 5. Register the device.
    const device = await DeviceService.registerDevice({
      deviceId: payload.deviceId,
      deviceName: payload.deviceName || payload.deviceId,
      ipAddress: payload.ipAddress,
      macAddress: payload.macAddress,
      firmwareVersion: payload.firmwareVersion,
      capabilities: payload.capabilities,
      metadata: payload.metadata,
    });

    // 6. Return registration confirmation.
    console.info(
      `[API /devices/register] Device registered: ${device.deviceId}`
    );

    return NextResponse.json(
      {
        success: true,
        registered: true,
        deviceId: device.deviceId,
        status: device.status,
        device,
      },
      { status: 200 }
    );
  } catch (error) {
    // 7. Log detailed errors on the server only.
    console.error("[API /devices/register] Registration failed:", error);

    if (error instanceof Error) {
      console.error("[API /devices/register] Error message:", error.message);
      console.error("[API /devices/register] Stack:", error.stack);
    }

    return NextResponse.json(
      {
        success: false,
        error: "Failed to register device",
      },
      { status: 500 }
    );
  }
}
