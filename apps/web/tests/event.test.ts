import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { NextRequest } from "next/server";
import { EventService } from "../lib/event-service";
import { createSessionToken } from "../lib/auth-service";
import { POST as snapshotPostHandler } from "../app/api/camera/snapshot/route";

describe("Motion Event & Idempotency Logic", () => {
  it("should create a new motion event with unique eventId", async () => {
    const eventId = `IDEMP-TEST-${Date.now()}`;
    const result = await EventService.ingestMotionEvent({
      eventId,
      deviceId: "WATCH-CAM-001",
      motionDetected: true,
      temperature: 21.5,
      humidity: 60.0,
    });

    expect(result.isDuplicate).toBe(false);
    expect(result.event.eventId).toBe(eventId);
    expect(result.event.temperatureAtCapture).toBe(21.5);
    expect(result.event.humidityAtCapture).toBe(60.0);
  });

  it("should reject duplicate event and return existing record with isDuplicate: true", async () => {
    const eventId = `IDEMP-TEST-DUP-${Date.now()}`;

    // First call: initial event ingestion
    const firstCall = await EventService.ingestMotionEvent({
      eventId,
      deviceId: "WATCH-CAM-001",
      motionDetected: true,
      temperature: 22.0,
      humidity: 58.0,
    });
    expect(firstCall.isDuplicate).toBe(false);

    // Second call: duplicate delivery attempt (e.g. Wi-Fi retry)
    const secondCall = await EventService.ingestMotionEvent({
      eventId,
      deviceId: "WATCH-CAM-001",
      motionDetected: true,
      temperature: 22.0,
      humidity: 58.0,
    });
    expect(secondCall.isDuplicate).toBe(true);
    expect(secondCall.event.eventId).toBe(eventId);
  });

  it("should process base64 image capture and assign stored imageUrl", async () => {
    const eventId = `IMG-TEST-${Date.now()}`;
    const testBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    const result = await EventService.ingestMotionEvent({
      eventId,
      deviceId: "WATCH-CAM-001",
      motionDetected: true,
      imageBase64: testBase64,
    });

    expect(result.event.imageUrl).toBeDefined();
    expect(result.event.imageUrl).toContain(eventId);
  });

  it("should return only real events when demoOverride is false", async () => {
    const realEvents = await EventService.getEvents({ demoOverride: false });
    for (const evt of realEvents) {
      expect(evt.isDemo).not.toBe(true);
    }
  });

  it("POST /api/camera/snapshot: rejects unauthenticated requests with 401", async () => {
    const req = new NextRequest("http://localhost:3000/api/camera/snapshot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "WATCH-CAM-001",
        imageBase64: "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==",
      }),
    });
    const res = await snapshotPostHandler(req);
    expect(res.status).toBe(401);
  });

  it("POST /api/camera/snapshot: rejects non-image payload with 400", async () => {
    const opToken = createSessionToken({
      uid: "usr-op-snap",
      email: "op@watch.conservation",
      displayName: "Op",
      role: "operator",
    });
    const req = new NextRequest("http://localhost:3000/api/camera/snapshot", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `watch_session=${opToken}`,
      },
      body: JSON.stringify({
        deviceId: "WATCH-CAM-001",
        imageBase64: Buffer.from("#!/bin/sh\necho bad").toString("base64"),
      }),
    });
    const res = await snapshotPostHandler(req);
    expect(res.status).toBe(400);
  });

  it("POST /api/camera/snapshot: persists valid JPEG snapshot permanently and retrieves it via EventService", async () => {
    const opToken = createSessionToken({
      uid: "usr-op-snap",
      email: "op@watch.conservation",
      displayName: "Op",
      role: "operator",
    });
    // Minimal valid JPEG magic-byte buffer
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
    const req = new NextRequest("http://localhost:3000/api/camera/snapshot", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `watch_session=${opToken}`,
      },
      body: JSON.stringify({
        deviceId: "WATCH-TEST-SNAP",
        imageBase64: jpegBytes.toString("base64"),
      }),
    });

    const res = await snapshotPostHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.eventId).toContain("WATCH-TEST-SNAP-SNAP-");
    expect(body.imageUrl).toContain("/api/images/serve?deviceId=WATCH-TEST-SNAP");

    const stored = await EventService.getEventById(body.eventId, false);
    expect(stored).not.toBeNull();
    expect(stored?.imageUrl).toBe(body.imageUrl);

    // Clean up test directory so storage/captures stays clean
    const testDir = path.resolve(process.cwd(), "storage", "captures", "WATCH-TEST-SNAP");
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });
});
