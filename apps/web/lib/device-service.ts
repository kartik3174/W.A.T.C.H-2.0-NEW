import {
  DeviceInfo,
  DeviceRegistrationPayload,
  DeviceHeartbeatPayload,
  DeviceStatus,
} from "@watch/shared-types";
import { getAdminFirestore, isFirebaseConfigured } from "./firebase/admin";
import { DEMO_DEVICES } from "./mock-data";

// Offline threshold in milliseconds (90 seconds without heartbeat)
export const OFFLINE_THRESHOLD_MS = 90 * 1000;

// In-Memory store for development without Firebase
const initialHardwareNode: DeviceInfo = {
  deviceId: "WATCH-CAM-001",
  deviceName: "WATCH-CAM-001",
  ipAddress: "10.101.3.205",
  macAddress: "A4:F0:0F:73:B7:00",
  status: "online",
  lastSeen: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  streamUrl: "http://10.101.3.205:81/stream",
  snapshotUrl: "http://10.101.3.205/capture",
  isDemo: false,
  metadata: {
    firmwareVersion: "1.0.0",
    hardwareModel: "AI-Thinker ESP32-CAM",
    cameraSensor: "OV3660",
    flashLedPin: 4,
  },
  capabilities: {
    hasCamera: true,
    hasPIR: true,
    hasDHT11: true,
    hasMicroSD: false,
    supportsMjpegStream: true,
  },
};

declare global {
  var __watchInMemoryDevices: Map<string, DeviceInfo> | undefined;
}
const inMemoryDevices: Map<string, DeviceInfo> =
  globalThis.__watchInMemoryDevices ??
  (globalThis.__watchInMemoryDevices = new Map<string, DeviceInfo>([
    ["WATCH-CAM-001", initialHardwareNode],
  ]));

export function calculateDeviceStatus(lastSeenIso: string, reportedStatus?: DeviceStatus): DeviceStatus {
  try {
    const lastSeenTime = new Date(lastSeenIso).getTime();
    const elapsed = Date.now() - lastSeenTime;
    if (elapsed > OFFLINE_THRESHOLD_MS) {
      return "offline";
    }
    return reportedStatus || "online";
  } catch {
    return "error";
  }
}

export function isDemoMode(): boolean {
  // Check explicit environment flag, default to true if no hardware or firebase configured
  if (process.env.NEXT_PUBLIC_WATCH_MODE === "hardware") {
    return false;
  }
  if (process.env.WATCH_MODE === "hardware") {
    return false;
  }
  return true;
}

export class DeviceService {
  static async getAllDevices(options?: { demoOverride?: boolean }): Promise<DeviceInfo[]> {
    const demo = options?.demoOverride ?? isDemoMode();

    // 1. Fetch real devices from configured backend store
    let realDevices: DeviceInfo[] = [];
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      const snapshot = await db.collection("devices").get();
      realDevices = snapshot.docs.map((doc: { data: () => unknown }) => {
        const data = doc.data() as DeviceInfo;
        return {
          ...data,
          status: calculateDeviceStatus(data.lastSeen, data.status),
        };
      });
    } else {
      const list = Array.from(inMemoryDevices.values());
      realDevices = list.map((d) => ({
        ...d,
        status: calculateDeviceStatus(d.lastSeen, d.status),
      }));
    }

    // In Hardware Mode: return ONLY real devices; never substitute simulated devices
    if (!demo) {
      return realDevices;
    }

    // In Demo Mode: include real devices and append clearly marked demo devices
    const demoList = DEMO_DEVICES.map((d) => ({
      ...d,
      isDemo: true,
      status: calculateDeviceStatus(d.lastSeen, d.status),
    }));

    const combined = [...realDevices];
    for (const d of demoList) {
      if (!combined.some((c) => c.deviceId === d.deviceId)) {
        combined.push(d);
      }
    }
    return combined;
  }

  static async getDeviceById(deviceId: string, demoOverride?: boolean): Promise<DeviceInfo | null> {
    // Check real store first
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      const doc = await db.collection("devices").doc(deviceId).get();
      if (doc.exists) {
        const data = doc.data() as DeviceInfo;
        return {
          ...data,
          status: calculateDeviceStatus(data.lastSeen, data.status),
        };
      }
    } else {
      const real = inMemoryDevices.get(deviceId);
      if (real) {
        return {
          ...real,
          status: calculateDeviceStatus(real.lastSeen, real.status),
        };
      }
    }

    // Only fallback to demo if demo mode is active
    const demo = demoOverride ?? isDemoMode();
    if (demo) {
      const demoMatch = DEMO_DEVICES.find((d) => d.deviceId === deviceId);
      if (demoMatch) {
        return {
          ...demoMatch,
          isDemo: true,
          status: calculateDeviceStatus(demoMatch.lastSeen, demoMatch.status),
        };
      }
    }

    return null;
  }

  static async registerDevice(payload: DeviceRegistrationPayload): Promise<DeviceInfo> {
    const nowIso = new Date().toISOString();
    const streamUrl = payload.ipAddress ? `http://${payload.ipAddress}/stream` : undefined;
    const snapshotUrl = payload.ipAddress ? `http://${payload.ipAddress}/capture` : undefined;

    const newDevice: DeviceInfo = {
      deviceId: payload.deviceId,
      deviceName: payload.deviceName || payload.deviceId,
      ipAddress: payload.ipAddress,
      macAddress: payload.macAddress,
      status: "online",
      lastSeen: nowIso,
      createdAt: nowIso,
      streamUrl,
      snapshotUrl,
      isDemo: false,
      metadata: {
        firmwareVersion: payload.firmwareVersion || "1.0.0",
        hardwareModel: payload.metadata?.hardwareModel || "AI-Thinker ESP32-CAM",
        cameraSensor: payload.metadata?.cameraSensor || "OV3660",
        flashLedPin: 4,
        ...payload.metadata,
      },
      capabilities: {
        hasCamera: true,
        hasPIR: true,
        hasDHT11: true,
        hasMicroSD: false,
        supportsMjpegStream: true,
        ...payload.capabilities,
      },
    };

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("devices").doc(payload.deviceId).set(newDevice, { merge: true });
    } else {
      inMemoryDevices.set(payload.deviceId, newDevice);
    }

    return newDevice;
  }

  static async processHeartbeat(payload: DeviceHeartbeatPayload): Promise<DeviceInfo | null> {
    const nowIso = new Date().toISOString();

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      const docRef = db.collection("devices").doc(payload.deviceId);
      const doc = await docRef.get();

      if (!doc.exists) {
        // Auto-register device if unknown
        const autoRegistered: DeviceInfo = {
          deviceId: payload.deviceId,
          deviceName: payload.deviceId,
          status: "online",
          lastSeen: nowIso,
          createdAt: nowIso,
          rssi: payload.rssi,
          isDemo: false,
          metadata: {
            firmwareVersion: "1.0.0",
            hardwareModel: "AI-Thinker ESP32-CAM",
            cameraSensor: "OV3660",
          },
          capabilities: {
            hasCamera: true,
            hasPIR: true,
            hasDHT11: true,
            hasMicroSD: false,
            supportsMjpegStream: true,
          },
        };
        await docRef.set(autoRegistered);
        return autoRegistered;
      }

      await docRef.update({
        lastSeen: nowIso,
        status: "online",
        rssi: payload.rssi,
      });

      const updated = (await docRef.get()).data() as DeviceInfo;
      return updated;
    }

    // In-memory update
    let device = inMemoryDevices.get(payload.deviceId);
    if (!device) {
      device = {
        deviceId: payload.deviceId,
        deviceName: payload.deviceId,
        status: "online",
        lastSeen: nowIso,
        createdAt: nowIso,
        rssi: payload.rssi,
        isDemo: false,
        metadata: {
          firmwareVersion: "1.0.0",
          hardwareModel: "AI-Thinker ESP32-CAM",
          cameraSensor: "OV3660",
        },
        capabilities: {
          hasCamera: true,
          hasPIR: true,
          hasDHT11: true,
          hasMicroSD: false,
          supportsMjpegStream: true,
        },
      };
    } else {
      device.lastSeen = nowIso;
      device.status = "online";
      if (payload.rssi !== undefined) device.rssi = payload.rssi;
    }

    inMemoryDevices.set(payload.deviceId, device);
    return device;
  }

  static async updateDeviceName(deviceId: string, newName: string): Promise<boolean> {
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("devices").doc(deviceId).update({ deviceName: newName });
      return true;
    }
    const d = inMemoryDevices.get(deviceId);
    if (d) {
      d.deviceName = newName;
      inMemoryDevices.set(deviceId, d);
      return true;
    }
    return false;
  }
}
