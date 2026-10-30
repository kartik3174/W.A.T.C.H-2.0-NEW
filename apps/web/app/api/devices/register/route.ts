import { NextResponse } from "next/server";
import { z } from "zod";
import { DeviceService } from "@/lib/device-service";
import { enforceDeviceAuth } from "@/lib/device-auth";
import { requireRole } from "@/lib/auth-service";

const registerSchema = z.object({
  deviceId: z.string().min(1, "deviceId is required"),
  deviceName: z.string().optional(),
  ipAddress: z.string().optional(),
  macAddress: z.string().optional(),
  firmwareVersion: z.string().optional(),
  capabilities: z
    .object({
      hasCamera: z.boolean().optional(),
      hasPIR: z.boolean().optional(),
      hasDHT11: z.boolean().optional(),
      hasMicroSD: z.boolean().optional(),
      supportsMjpegStream: z.boolean().optional(),
    })
    .optional(),
  metadata: z.record(z.unknown()).optional(),
});

export async function POST(request: Request) {
  try {
    // 1. Authorize: allow either physical device with X-Device-Token OR dashboard operator/admin
    const deviceAuthError = enforceDeviceAuth(request);
    if (deviceAuthError) {
      const userAuth = requireRole(request, ["administrator", "operator"]);
      if (!userAuth.authorized) {
        return deviceAuthError;
      }
    }

    const body = await request.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const device = await DeviceService.registerDevice({
      deviceId: parsed.data.deviceId,
      deviceName: parsed.data.deviceName || parsed.data.deviceId,
      ipAddress: parsed.data.ipAddress,
      macAddress: parsed.data.macAddress,
      firmwareVersion: parsed.data.firmwareVersion,
      capabilities: parsed.data.capabilities,
      metadata: parsed.data.metadata as Record<string, any>,
    });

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
    console.error("[API /devices/register] Error:", error);
    return NextResponse.json({ error: "Failed to register device" }, { status: 500 });
  }
}
