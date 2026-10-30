import { describe, it, expect, beforeEach } from "vitest";
import { AlertService, DEFAULT_THRESHOLDS } from "../lib/alert-service";

describe("Alert Threshold & Deduplication Logic", () => {
  beforeEach(() => {
    process.env.WATCH_MODE = "hardware";
  });

  it("should trigger alert when temperature exceeds high threshold", async () => {
    const triggered = await AlertService.checkSensorThresholds(
      "WATCH-CAM-HOT",
      DEFAULT_THRESHOLDS.tempHigh + 2,
      50.0
    );
    expect(triggered).toBe(true);

    const alerts = await AlertService.getAlerts(10, false);
    const hotAlert = alerts.find((a) => a.deviceId === "WATCH-CAM-HOT" && a.type === "temp_high");
    expect(hotAlert).toBeDefined();
    expect(hotAlert?.severity).toBe("warning");
  });

  it("should trigger alert when temperature drops below freezing threshold", async () => {
    const triggered = await AlertService.checkSensorThresholds(
      "WATCH-CAM-COLD",
      DEFAULT_THRESHOLDS.tempLow - 3,
      50.0
    );
    expect(triggered).toBe(true);

    const alerts = await AlertService.getAlerts(10, false);
    const coldAlert = alerts.find((a) => a.deviceId === "WATCH-CAM-COLD" && a.type === "temp_low");
    expect(coldAlert).toBeDefined();
  });

  it("should suppress immediate duplicate alerts within cooldown window", async () => {
    const firstAlert = await AlertService.createAlert({
      type: "hardware_error",
      severity: "warning",
      title: "Camera Bus Error",
      message: "I2C bus timeout",
      deviceId: "WATCH-CAM-BUS-TEST",
    });
    expect(firstAlert).not.toBeNull();

    // Immediate second trigger for same device and type
    const duplicateAlert = await AlertService.createAlert({
      type: "hardware_error",
      severity: "warning",
      title: "Camera Bus Error",
      message: "I2C bus timeout duplicate",
      deviceId: "WATCH-CAM-BUS-TEST",
    });
    expect(duplicateAlert).toBeNull(); // Suppressed by deduplication
  });
});
