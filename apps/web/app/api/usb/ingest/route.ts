import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { enforceDeviceAuth } from "@/lib/device-auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limiter";
import { DeviceService } from "@/lib/device-service";
import { SensorService } from "@/lib/sensor-service";
import { EventService } from "@/lib/event-service";
import { UsbService } from "@/lib/usb-service";
import {
  MAX_IMAGE_SIZE_BYTES,
  sanitizeIdentifier,
  validateImageMagicBytes,
} from "@/lib/storage-service";

export const dynamic = "force-dynamic";

const UsbIngestSchema = z.object({
  eventType: z.enum([
    "BRIDGE_STATUS",
    "DEVICE_INFO",
    "DEVICE_STATUS",
    "SENSOR_DATA",
    "HEARTBEAT",
    "MOTION_EVENT",
    "CAMERA_SNAPSHOT",
    "CAMERA_FRAME",
    "ERROR",
  ]),
  deviceId: z.string().min(1).max(64),
  comPort: z
    .string()
    .regex(/^(COM\d{1,3}|\/dev\/tty[A-Za-z0-9._-]+)$/, "Invalid serial port format")
    .optional()
    .default("COM4"),
  baudRate: z.number().int().min(9600).max(921600).optional().default(115200),
  transportMode: z.enum(["USB", "Wi-Fi Fallback"]).optional().default("USB"),
  receivedImages: z.number().int().min(0).max(1_000_000).optional(),
  serialErrors: z.number().int().min(0).max(1_000_000).optional(),
  seq: z.number().int().min(0).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export async function POST(request: NextRequest) {
  try {
    // 1. Enforce device authentication via X-Device-Token
    const authError = enforceDeviceAuth(request);
    if (authError) return authError;

    // 2. Rate limiting per device/IP
    const clientIp = getClientIp(request);
    const rate = checkRateLimit(clientIp, {
      maxRequests: 180,
      windowSeconds: 60,
      prefix: "usb_ingest",
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "TooManyRequests", message: `Rate limit exceeded. Retry in ${rate.resetSeconds}s.` },
        { status: 429 }
      );
    }

    // 3. Parse and validate request JSON
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "BadRequest", message: "Invalid JSON payload" },
        { status: 400 }
      );
    }

    const parsed = UsbIngestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "ValidationError", message: parsed.error.issues[0]?.message || "Invalid USB ingest payload" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const safeDeviceId = sanitizeIdentifier(data.deviceId);

    if (data.seq !== undefined) {
      const seqKey = `${data.eventType}:${data.seq}`;
      if (UsbService.isDuplicateSequence(safeDeviceId, seqKey)) {
        const commands = UsbService.drainCommands(safeDeviceId);
        return NextResponse.json(
          {
            success: true,
            duplicate: true,
            deviceId: safeDeviceId,
            usbStatus: UsbService.getStatus(safeDeviceId),
            commands,
          },
          { status: 200 }
        );
      }
    }

    const p = data.payload;
    let resultData: Record<string, unknown> = {};

    switch (data.eventType) {
      case "BRIDGE_STATUS": {
        const connected = typeof p.connected === "boolean" ? p.connected : true;
        const lastError = typeof p.error === "string" ? p.error.slice(0, 200) : null;
        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: connected,
          esp32FrameReceived: false,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError,
        });
        break;
      }

      case "DEVICE_INFO": {
        const model = typeof p.model === "string" ? p.model.slice(0, 80) : "AI-Thinker ESP32-CAM";
        const sensorModel = typeof p.sensor === "string" ? p.sensor.slice(0, 32) : "OV3660";
        const fwVersion = typeof p.firmwareVersion === "string" ? p.firmwareVersion.slice(0, 32) : "1.0.0";

        await DeviceService.registerDevice({
          deviceId: safeDeviceId,
          deviceName: safeDeviceId,
          firmwareVersion: fwVersion,
          metadata: {
            hardwareModel: model,
            cameraSensor: sensorModel,
            firmwareVersion: fwVersion,
            flashLedPin: 4,
          },
        });

        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: true,
          esp32FrameReceived: true,
          eventType: data.eventType,
          firmwareVersion: fwVersion,
          cameraSensor: sensorModel,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError: null,
        });
        break;
      }

      case "DEVICE_STATUS":
      case "HEARTBEAT": {
        const uptimeSeconds = typeof p.uptimeSeconds === "number" ? p.uptimeSeconds : 0;
        const rssi = typeof p.rssi === "number" ? p.rssi : undefined;
        const freeHeap = typeof p.freeHeap === "number" ? p.freeHeap : undefined;
        const temperature = typeof p.temperature === "number" ? p.temperature : undefined;
        const humidity = typeof p.humidity === "number" ? p.humidity : undefined;

        const device = await DeviceService.processHeartbeat({
          deviceId: safeDeviceId,
          status: "online",
          uptimeSeconds,
          rssi,
          freeHeap,
          temperature,
          humidity,
        });

        if (!device) {
          return NextResponse.json(
            { error: "UnknownDevice", message: "Register the device with DEVICE_INFO before sending heartbeat events." },
            { status: 404 }
          );
        }

        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: true,
          esp32FrameReceived: true,
          eventType: data.eventType,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError: null,
        });
        resultData = { device };
        break;
      }

      case "SENSOR_DATA": {
        const temperature = typeof p.temperature === "number" ? p.temperature : undefined;
        const humidity = typeof p.humidity === "number" ? p.humidity : undefined;
        const isValid = typeof p.isValid === "boolean" ? p.isValid : true;
        const uptimeSeconds = typeof p.uptimeSeconds === "number" ? p.uptimeSeconds : 0;

        const { reading, alertCreated } = await SensorService.ingestReading({
          deviceId: safeDeviceId,
          temperature,
          humidity,
          isValid,
        });

        await DeviceService.processHeartbeat({
          deviceId: safeDeviceId,
          status: "online",
          uptimeSeconds,
          temperature: reading.temperature ?? undefined,
          humidity: reading.humidity ?? undefined,
        });

        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: true,
          esp32FrameReceived: true,
          eventType: data.eventType,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError: null,
        });
        resultData = { reading, alertCreated };
        break;
      }

      case "MOTION_EVENT": {
        const rawEventId = typeof p.eventId === "string" && p.eventId.trim() ? p.eventId : `${safeDeviceId}-USB-EVT-${Date.now()}`;
        const safeEventId = sanitizeIdentifier(rawEventId);
        const temperature = typeof p.temperature === "number" ? p.temperature : undefined;
        const humidity = typeof p.humidity === "number" ? p.humidity : undefined;

        const eventResult = await EventService.ingestMotionEvent({
          eventId: safeEventId,
          deviceId: safeDeviceId,
          motionDetected: true,
          temperature,
          humidity,
          sdCardSaved: false,
        });

        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: true,
          esp32FrameReceived: true,
          eventType: data.eventType,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError: null,
        });
        resultData = { event: eventResult.event, isDuplicate: eventResult.isDuplicate };
        break;
      }

      case "CAMERA_SNAPSHOT": {
        const imageBase64 = typeof p.imageBase64 === "string" ? p.imageBase64 : "";
        if (!imageBase64) {
          return NextResponse.json(
            { error: "ValidationError", message: "imageBase64 is required for CAMERA_SNAPSHOT" },
            { status: 400 }
          );
        }

        const imageBuffer = Buffer.from(imageBase64, "base64");
        if (imageBuffer.length === 0 || imageBuffer.length > MAX_IMAGE_SIZE_BYTES) {
          return NextResponse.json(
            { error: "PayloadTooLarge", message: "Snapshot image exceeds size bounds" },
            { status: 413 }
          );
        }

        const magicCheck = validateImageMagicBytes(imageBuffer);
        if (!magicCheck.valid || magicCheck.format !== "jpeg") {
          return NextResponse.json(
            { error: "InvalidMedia", message: magicCheck.error || "Invalid JPEG signature" },
            { status: 415 }
          );
        }

        const latestSensor = await SensorService.getLatestReading(safeDeviceId, { demoOverride: false });
        const rawEventId = typeof p.eventId === "string" && p.eventId.trim() ? sanitizeIdentifier(p.eventId) : null;

        let savedEvent = null;
        if (rawEventId) {
          savedEvent = await EventService.attachSnapshotToEvent({
            deviceId: safeDeviceId,
            eventId: rawEventId,
            imageBuffer,
          });
        }

        if (!savedEvent) {
          savedEvent = await EventService.saveManualSnapshot({
            deviceId: safeDeviceId,
            imageBuffer,
            temperature: latestSensor?.temperature ?? null,
            humidity: latestSensor?.humidity ?? null,
            runAiDetection: true,
          });
        }

        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: true,
          esp32FrameReceived: true,
          eventType: data.eventType,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError: null,
        });
        resultData = { event: savedEvent };
        break;
      }

      case "CAMERA_FRAME": {
        const imageBase64 = typeof p.imageBase64 === "string" ? p.imageBase64 : "";
        if (!imageBase64) {
          return NextResponse.json(
            { error: "ValidationError", message: "imageBase64 is required for CAMERA_FRAME" },
            { status: 400 }
          );
        }

        const imageBuffer = Buffer.from(imageBase64, "base64");
        if (imageBuffer.length === 0 || imageBuffer.length > MAX_IMAGE_SIZE_BYTES) {
          return NextResponse.json(
            { error: "PayloadTooLarge", message: "Preview frame exceeds size bounds" },
            { status: 413 }
          );
        }

        const magicCheck = validateImageMagicBytes(imageBuffer);
        if (!magicCheck.valid || magicCheck.format !== "jpeg") {
          return NextResponse.json(
            { error: "InvalidMedia", message: magicCheck.error || "Invalid JPEG signature" },
            { status: 415 }
          );
        }

        const width = typeof p.width === "number" ? p.width : 320;
        const height = typeof p.height === "number" ? p.height : 240;
        UsbService.setPreviewFrame(safeDeviceId, imageBuffer, width, height);

        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: true,
          esp32FrameReceived: true,
          eventType: data.eventType,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError: null,
        });
        resultData = { previewStored: true, bytes: imageBuffer.length };
        break;
      }

      case "ERROR": {
        const msg = typeof p.message === "string" ? p.message.slice(0, 200) : "ESP32 USB protocol error";
        UsbService.updateFromBridge({
          deviceId: safeDeviceId,
          comPort: data.comPort,
          baudRate: data.baudRate,
          bridgeConnected: true,
          esp32FrameReceived: true,
          eventType: data.eventType,
          receivedImages: data.receivedImages,
          serialErrors: data.serialErrors,
          lastError: msg,
        });
        break;
      }
    }

    const commands = UsbService.drainCommands(safeDeviceId);
    const usbStatus = UsbService.getStatus(safeDeviceId);

    return NextResponse.json(
      {
        success: true,
        deviceId: safeDeviceId,
        eventType: data.eventType,
        usbStatus,
        commands,
        ...resultData,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("[API /usb/ingest] Error:", err);
    return NextResponse.json(
      { error: "InternalServerError", message: "Failed to process USB ingestion" },
      { status: 500 }
    );
  }
}
