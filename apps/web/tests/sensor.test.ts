import { describe, it, expect } from "vitest";
import { validateDHTReading, SensorService } from "../lib/sensor-service";

describe("DHT11 Sensor Validation Logic", () => {
  it("should validate and sanitize valid temperature and humidity readings", () => {
    const res = validateDHTReading(23.456, 55.789, true);
    expect(res.valid).toBe(true);
    expect(res.sanitizedTemp).toBe(23.5);
    expect(res.sanitizedHumidity).toBe(55.8);
    expect(res.error).toBeUndefined();
  });

  it("should reject NaN temperature and never treat it as 0°C", () => {
    const res = validateDHTReading(NaN, 55.0, true);
    expect(res.valid).toBe(false);
    expect(res.sanitizedTemp).toBeNull();
    expect(res.error).toContain("null or NaN");
  });

  it("should reject NaN humidity and never treat it as 0%", () => {
    const res = validateDHTReading(22.0, NaN, true);
    expect(res.valid).toBe(false);
    expect(res.sanitizedHumidity).toBeNull();
    expect(res.error).toContain("null or NaN");
  });

  it("should reject physically impossible readings outside boundaries", () => {
    const resHot = validateDHTReading(95.0, 50.0, true);
    expect(resHot.valid).toBe(false);

    const resHum = validateDHTReading(25.0, 105.0, true);
    expect(resHum.valid).toBe(false);
  });

  it("should reject readings when sensor reports invalid flag", () => {
    const res = validateDHTReading(22.0, 50.0, false);
    expect(res.valid).toBe(false);
    expect(res.error).toContain("invalid read flag");
  });

  it("should validate 0°C as a valid temperature without converting to null or missing", () => {
    const res = validateDHTReading(0.0, 45.0, true);
    expect(res.valid).toBe(true);
    expect(res.sanitizedTemp).toBe(0.0);
    expect(res.sanitizedHumidity).toBe(45.0);
  });

  it("should ingest sensor reading via service", async () => {
    const { reading } = await SensorService.ingestReading({
      deviceId: "WATCH-CAM-TEST",
      temperature: 24.5,
      humidity: 50.0,
      isValid: true,
    });

    expect(reading.temperature).toBe(24.5);
    expect(reading.humidity).toBe(50.0);
    expect(reading.isValid).toBe(true);
  });

  it("should prioritize real ingested sensor reading over demo fallback", async () => {
    await SensorService.ingestReading({
      deviceId: "WATCH-CAM-REAL-1",
      temperature: 18.2,
      humidity: 62.1,
      isValid: true,
    });

    const latest = await SensorService.getLatestReading("WATCH-CAM-REAL-1");
    expect(latest).not.toBeNull();
    expect(latest?.deviceId).toBe("WATCH-CAM-REAL-1");
    expect(latest?.temperature).toBe(18.2);
  });

  it("should return null in hardware mode when querying nonexistent device without demo fallback", async () => {
    const reading = await SensorService.getLatestReading("NON-EXISTENT-DEVICE-999", { demoOverride: false });
    expect(reading).toBeNull();
  });
});
