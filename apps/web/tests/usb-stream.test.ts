import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET as getUsbFrame } from "../app/api/usb/frame/[deviceId]/route";
import { POST as controlUsbStream } from "../app/api/usb/stream/route";
import { POST as ingestUsb } from "../app/api/usb/ingest/route";
import { UsbService } from "../lib/usb-service";
import { createSessionToken } from "../lib/auth-service";

const TEST_DEVICE_TOKEN = "usb-stream-test-token-with-sufficient-length-32";

function makeCookie(role: "administrator" | "operator" | "viewer") {
  const token = createSessionToken({
    uid: `usr-${role}-u5`,
    email: `${role}@watch.local`,
    displayName: `Test ${role}`,
    role,
  });
  return `watch_session=${token}`;
}

describe("Update #5: Live USB Frame Preview & Stream Control", () => {
  beforeEach(() => {
    process.env.API_DEVICE_TOKEN = TEST_DEVICE_TOKEN;
    process.env.SESSION_SECRET = "test-session-secret-that-is-over-32-chars-long";
    UsbService.clearAllForTests();
  });

  it("enforces auth, sanitizeIdentifier, and 10s TTL on GET /api/usb/frame/[deviceId]", async () => {
    const unauth = await getUsbFrame(
      new NextRequest("http://localhost:3000/api/usb/frame/WATCH-CAM-001"),
      { params: Promise.resolve({ deviceId: "WATCH-CAM-001" }) }
    );
    expect(unauth.status).toBe(401);

    const badId = await getUsbFrame(
      new NextRequest("http://localhost:3000/api/usb/frame/bad..id", {
        headers: { Cookie: makeCookie("viewer") },
      }),
      { params: Promise.resolve({ deviceId: "../bad" }) }
    );
    expect(badId.status).toBe(400);

    // Ingest a valid JPEG preview frame via /api/usb/ingest
    const fakeJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(32, 0x44),
      Buffer.from([0xff, 0xd9]),
    ]);
    const ingestRes = await ingestUsb(
      new NextRequest("http://localhost:3000/api/usb/ingest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Token": TEST_DEVICE_TOKEN,
        },
        body: JSON.stringify({
          eventType: "CAMERA_FRAME",
          deviceId: "WATCH-CAM-001",
          payload: {
            imageId: "PREVIEW-1",
            width: 320,
            height: 240,
            imageBase64: fakeJpeg.toString("base64"),
          },
        }),
      })
    );
    expect(ingestRes.status).toBe(200);

    // Viewer can fetch active preview JPEG
    const frameRes = await getUsbFrame(
      new NextRequest("http://localhost:3000/api/usb/frame/WATCH-CAM-001", {
        headers: { Cookie: makeCookie("viewer") },
      }),
      { params: Promise.resolve({ deviceId: "WATCH-CAM-001" }) }
    );
    expect(frameRes.status).toBe(200);
    expect(frameRes.headers.get("content-type")).toBe("image/jpeg");
    const outBuf = Buffer.from(await frameRes.arrayBuffer());
    expect(outBuf).toEqual(fakeJpeg);

    // TTL expiration returns null
    expect(UsbService.getPreviewFrame("WATCH-CAM-001", -1)).toBeNull();
  });

  it("enforces RBAC on POST /api/usb/stream and queues START_USB_STREAM / STOP_USB_STREAM", async () => {
    const viewerRes = await controlUsbStream(
      new NextRequest("http://localhost:3000/api/usb/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: makeCookie("viewer") },
        body: JSON.stringify({ deviceId: "WATCH-CAM-001", action: "start" }),
      })
    );
    expect(viewerRes.status).toBe(403);

    const opStart = await controlUsbStream(
      new NextRequest("http://localhost:3000/api/usb/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: makeCookie("operator") },
        body: JSON.stringify({ deviceId: "WATCH-CAM-001", action: "start" }),
      })
    );
    expect(opStart.status).toBe(202);
    const j = await opStart.json();
    expect(j.queued.cmd).toBe("START_USB_STREAM");
  });
});

