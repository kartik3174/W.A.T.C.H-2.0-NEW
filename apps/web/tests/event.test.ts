import { describe, it, expect } from "vitest";
import { EventService } from "../lib/event-service";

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
});
