import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { validateDeviceToken } from "../lib/device-auth";
import { POST as registerHandler } from "../app/api/devices/register/route";
import { POST as heartbeatHandler } from "../app/api/devices/heartbeat/route";
import { POST as sensorHandler } from "../app/api/sensors/ingest/route";
import { POST as motionHandler } from "../app/api/events/motion/route";
import { POST as uploadHandler } from "../app/api/images/upload/route";

describe("Device Ingestion Authentication & Token Enforcement", () => {
  const originalToken = process.env.API_DEVICE_TOKEN;

  beforeEach(() => {
    process.env.API_DEVICE_TOKEN = "test-secret-token-12345";
  });

  afterEach(() => {
    process.env.API_DEVICE_TOKEN = originalToken;
  });

  it("validateDeviceToken rejects missing or incorrect credentials", () => {
    // Missing
    const missingReq = new Request("http://localhost:3000/api/devices/heartbeat");
    expect(validateDeviceToken(missingReq).authorized).toBe(false);

    // Wrong token
    const wrongReq = new Request("http://localhost:3000/api/devices/heartbeat", {
      headers: { "X-Device-Token": "wrong-token" },
    });
    expect(validateDeviceToken(wrongReq).authorized).toBe(false);
  });

  it("validateDeviceToken accepts valid X-Device-Token and Bearer authorization", () => {
    // X-Device-Token
    const headerReq = new Request("http://localhost:3000/api/devices/heartbeat", {
      headers: { "X-Device-Token": "test-secret-token-12345" },
    });
    expect(validateDeviceToken(headerReq).authorized).toBe(true);

    // Bearer token
    const bearerReq = new Request("http://localhost:3000/api/devices/heartbeat", {
      headers: { Authorization: "Bearer test-secret-token-12345" },
    });
    expect(validateDeviceToken(bearerReq).authorized).toBe(true);
  });

  it("blocks unauthenticated device registration with 401", async () => {
    const req = new Request("http://localhost:3000/api/devices/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "ESP-UNAUTH", ipAddress: "192.168.1.50" }),
    });
    const res = await registerHandler(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toContain("Unauthorized");
  });

  it("blocks unauthenticated device heartbeat with 401", async () => {
    const req = new Request("http://localhost:3000/api/devices/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "ESP-UNAUTH", status: "online" }),
    });
    const res = await heartbeatHandler(req);
    expect(res.status).toBe(401);
  });

  it("blocks unauthenticated sensor ingestion with 401", async () => {
    const req = new Request("http://localhost:3000/api/sensors/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "ESP-UNAUTH", temperature: 25.0, humidity: 60.0, isValid: true }),
    });
    const res = await sensorHandler(req);
    expect(res.status).toBe(401);
  });

  it("blocks unauthenticated motion events with 401", async () => {
    const req = new Request("http://localhost:3000/api/events/motion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "ESP-UNAUTH", motionDetected: true }),
    });
    const res = await motionHandler(req);
    expect(res.status).toBe(401);
  });

  it("blocks unauthenticated image uploads with 401", async () => {
    const req = new Request("http://localhost:3000/api/images/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "ESP-UNAUTH", imageBase64: "dGVzdA==" }),
    });
    const res = await uploadHandler(req);
    expect(res.status).toBe(401);
  });

  it("allows authenticated sensor ingestion when valid token is provided", async () => {
    const req = new Request("http://localhost:3000/api/sensors/ingest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Token": "test-secret-token-12345",
      },
      body: JSON.stringify({
        deviceId: "WATCH-AUTH-DEVICE",
        temperature: 24.0,
        humidity: 55.0,
        isValid: true,
      }),
    });
    const res = await sensorHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.reading.temperature).toBe(24.0);
  });

  it("fails securely and returns 500 configuration error if API_DEVICE_TOKEN is unset", () => {
    delete process.env.API_DEVICE_TOKEN;
    const req = new Request("http://localhost:3000/api/devices/heartbeat", {
      headers: { "X-Device-Token": "some-token" },
    });
    const result = validateDeviceToken(req);
    expect(result.authorized).toBe(false);
    expect(result.status).toBe(500);
    expect(result.error).toContain("API_DEVICE_TOKEN is not configured");
  });
});
