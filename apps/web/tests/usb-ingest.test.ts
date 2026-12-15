import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST as ingestUsb } from "../app/api/usb/ingest/route";
import { GET as getUsbStatus, POST as queueUsbCommand } from "../app/api/usb/status/route";
import { UsbService } from "../lib/usb-service";
import { SensorService } from "../lib/sensor-service";
import { EventService } from "../lib/event-service";
import { createSessionToken } from "../lib/auth-service";

const TEST_DEVICE_TOKEN = "usb-bridge-test-token-with-sufficient-length-32";

function buildSessionCookie(role: "administrator" | "operator" | "viewer") {
  const token = createSessionToken({
    uid: `test-${role}`,
    email: `${role}@watch.local`,
    role,
    displayName: `Test ${role}`,
  });
  return `watch_session=${token}`;
}

describe("Phase 3: USB Serial Ingest & Dashboard Controls", () => {
  beforeEach(() => {
    process.env.API_DEVICE_TOKEN = TEST_DEVICE_TOKEN;
    process.env.SESSION_SECRET = "test-session-secret-that-is-over-32-chars-long";
    UsbService.clearAllForTests();
  });

  it("enforces X-Device-Token authentication on POST /api/usb/ingest", async () => {
    const req = new NextRequest("http://localhost:3000/api/usb/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventType: "HEARTBEAT",
        deviceId: "WATCH-CAM-001",
        payload: { uptimeSeconds: 10 },
      }),
    });
    const res = await ingestUsb(req);
    expect(res.status).toBe(401);

    const badReq = new NextRequest("http://localhost:3000/api/usb/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Token": "wrong-token",
      },
      body: JSON.stringify({
        eventType: "HEARTBEAT",
        deviceId: "WATCH-CAM-001",
        payload: { uptimeSeconds: 10 },
      }),
    });
    const badRes = await ingestUsb(badReq);
    expect(badRes.status).toBe(401);
  });

  it("validates Zod schema and rejects invalid COM port or eventType", async () => {
    const req = new NextRequest("http://localhost:3000/api/usb/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Token": TEST_DEVICE_TOKEN,
      },
      body: JSON.stringify({
        eventType: "SENSOR_DATA",
        deviceId: "WATCH-CAM-001",
        comPort: "../../etc/passwd",
        payload: { temperature: 28.4, humidity: 45 },
      }),
    });
    const res = await ingestUsb(req);
    expect(res.status).toBe(400);
  });

  it("ingests verified DHT11 telemetry, marks USB verified, and avoids false status on BRIDGE_STATUS alone", async () => {
    // Bridge process starting up without ESP32 frames must NOT mark esp32Verified=true
    const bridgeStartReq = new NextRequest("http://localhost:3000/api/usb/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Token": TEST_DEVICE_TOKEN,
      },
      body: JSON.stringify({
        eventType: "BRIDGE_STATUS",
        deviceId: "WATCH-CAM-001",
        comPort: "COM4",
        baudRate: 115200,
        payload: { connected: true },
      }),
    });
    const bridgeRes = await ingestUsb(bridgeStartReq);
    expect(bridgeRes.status).toBe(200);
    const bridgeJson = await bridgeRes.json();
    expect(bridgeJson.usbStatus.bridgeConnected).toBe(true);
    expect(bridgeJson.usbStatus.esp32Verified).toBe(false);
    expect(bridgeJson.usbStatus.transportMode).toBe("Disconnected");

    // Real ESP32 SENSOR_DATA verifies USB link and stores telemetry
    const sensorReq = new NextRequest("http://localhost:3000/api/usb/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Token": TEST_DEVICE_TOKEN,
      },
      body: JSON.stringify({
        eventType: "SENSOR_DATA",
        deviceId: "WATCH-CAM-001",
        comPort: "COM4",
        seq: 101,
        payload: { temperature: 29.4, humidity: 48.0, isValid: true },
      }),
    });
    const sensorRes = await ingestUsb(sensorReq);
    expect(sensorRes.status).toBe(200);
    const sensorJson = await sensorRes.json();
    expect(sensorJson.usbStatus.esp32Verified).toBe(true);
    expect(sensorJson.usbStatus.transportMode).toBe("USB");

    const latest = await SensorService.getLatestReading("WATCH-CAM-001", { demoOverride: false });
    expect(latest?.temperature).toBe(29.4);
    expect(latest?.humidity).toBe(48.0);
  });

  it("prevents duplicate sequence numbers and rejects non-JPEG snapshot uploads", async () => {
    const seqReq = () =>
      new NextRequest("http://localhost:3000/api/usb/ingest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Token": TEST_DEVICE_TOKEN,
        },
        body: JSON.stringify({
          eventType: "SENSOR_DATA",
          deviceId: "WATCH-CAM-001",
          seq: 555,
          payload: { temperature: 31.0, humidity: 40.0, isValid: true },
        }),
      });

    const r1 = await ingestUsb(seqReq());
    const j1 = await r1.json();
    expect(j1.duplicate).toBeUndefined();

    const r2 = await ingestUsb(seqReq());
    const j2 = await r2.json();
    expect(j2.duplicate).toBe(true);

    // Non-JPEG magic bytes must be rejected with 415
    const invalidSnapshotReq = new NextRequest("http://localhost:3000/api/usb/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Token": TEST_DEVICE_TOKEN,
      },
      body: JSON.stringify({
        eventType: "CAMERA_SNAPSHOT",
        deviceId: "WATCH-CAM-001",
        payload: {
          imageId: "IMG-BAD-1",
          imageBase64: Buffer.from("NOT_A_VALID_JPEG_FILE_PAYLOAD").toString("base64"),
        },
      }),
    });
    const badSnapRes = await ingestUsb(invalidSnapshotReq);
    expect(badSnapRes.status).toBe(415);
  });

  it("attaches valid JPEG snapshot to motion event and relays queued dashboard commands", async () => {
    // Unauthenticated viewer cannot queue commands; authenticated operator can
    const unauthCmd = new NextRequest("http://localhost:3000/api/usb/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "WATCH-CAM-001", cmd: "CAPTURE_SNAPSHOT" }),
    });
    expect((await queueUsbCommand(unauthCmd)).status).toBe(401);

    const viewerCmd = new NextRequest("http://localhost:3000/api/usb/status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: buildSessionCookie("viewer"),
      },
      body: JSON.stringify({ deviceId: "WATCH-CAM-001", cmd: "CAPTURE_SNAPSHOT" }),
    });
    expect((await queueUsbCommand(viewerCmd)).status).toBe(403);

    const operatorCmd = new NextRequest("http://localhost:3000/api/usb/status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: buildSessionCookie("operator"),
      },
      body: JSON.stringify({ deviceId: "WATCH-CAM-001", cmd: "CAPTURE_SNAPSHOT" }),
    });
    expect((await queueUsbCommand(operatorCmd)).status).toBe(202);

    // Ingest motion event, then attach JPEG snapshot
    const eventId = `WATCH-CAM-001-USB-TEST-${Date.now()}`;
    const motionRes = await ingestUsb(
      new NextRequest("http://localhost:3000/api/usb/ingest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Token": TEST_DEVICE_TOKEN,
        },
        body: JSON.stringify({
          eventType: "MOTION_EVENT",
          deviceId: "WATCH-CAM-001",
          payload: { eventId, temperature: 27.5, humidity: 50.0 },
        }),
      })
    );
    expect(motionRes.status).toBe(200);
    const motionJson = await motionRes.json();
    expect(motionJson.commands.length).toBe(1);
    expect(motionJson.commands[0].cmd).toBe("CAPTURE_SNAPSHOT");

    const fakeJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0x22), Buffer.from([0xff, 0xd9])]);
    const snapRes = await ingestUsb(
      new NextRequest("http://localhost:3000/api/usb/ingest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Token": TEST_DEVICE_TOKEN,
        },
        body: JSON.stringify({
          eventType: "CAMERA_SNAPSHOT",
          deviceId: "WATCH-CAM-001",
          receivedImages: 1,
          payload: {
            imageId: eventId,
            eventId,
            imageBase64: fakeJpeg.toString("base64"),
          },
        }),
      })
    );
    expect(snapRes.status).toBe(200);

    const saved = await EventService.getEventById(eventId, false);
    expect(saved?.uploadStatus).toBe("uploaded");
    expect(saved?.imageUrl).toContain(eventId);

    // Viewer can read status
    const statusRes = await getUsbStatus(
      new NextRequest("http://localhost:3000/api/usb/status?deviceId=WATCH-CAM-001", {
        headers: { Cookie: buildSessionCookie("viewer") },
      })
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.esp32Verified).toBe(true);
    expect(statusJson.receivedImages).toBe(1);
  });
});
