import { describe, it, expect } from "vitest";
import { calculateDeviceStatus, DeviceService } from "../lib/device-service";

describe("Device Status & Registration Logic", () => {
  it("should calculate online status when heartbeat was recent", () => {
    const recentIso = new Date(Date.now() - 20 * 1000).toISOString(); // 20s ago
    const status = calculateDeviceStatus(recentIso, "online");
    expect(status).toBe("online");
  });

  it("should calculate offline status when heartbeat exceeded 90s threshold", () => {
    const staleIso = new Date(Date.now() - 120 * 1000).toISOString(); // 120s ago
    const status = calculateDeviceStatus(staleIso, "online");
    expect(status).toBe("offline");
  });

  it("should register a new device and populate default capabilities", async () => {
    const device = await DeviceService.registerDevice({
      deviceId: "TEST-CAM-999",
      deviceName: "Test Camera 999",
      ipAddress: "192.168.1.200",
      firmwareVersion: "1.0.0",
    });

    expect(device.deviceId).toBe("TEST-CAM-999");
    expect(device.deviceName).toBe("Test Camera 999");
    expect(device.status).toBe("online");
    expect(device.capabilities.hasCamera).toBe(true);
    expect(device.capabilities.hasPIR).toBe(true);
    expect(device.streamUrl).toBe("http://192.168.1.200/stream");
  });

  it("should process device heartbeat and update lastSeen", async () => {
    const updated = await DeviceService.processHeartbeat({
      deviceId: "TEST-CAM-999",
      uptimeSeconds: 120,
      rssi: -58,
      status: "online",
    });

    expect(updated).not.toBeNull();
    expect(updated?.deviceId).toBe("TEST-CAM-999");
    expect(updated?.rssi).toBe(-58);
  });
});
