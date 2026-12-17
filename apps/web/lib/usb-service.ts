import crypto from "node:crypto";

export type TransportMode = "USB" | "Wi-Fi Fallback" | "Disconnected";

export interface UsbQueuedCommand {
  id: string;
  cmd:
    | "CAPTURE_SNAPSHOT"
    | "STATUS"
    | "PING"
    | "BUZZER_ON"
    | "BUZZER_OFF"
    | "SET_MODE"
    | "START_USB_STREAM"
    | "STOP_USB_STREAM"
    | "REBOOT";
  mode?: "USB" | "WIFI" | "HYBRID";
  createdAt: string;
}

export interface UsbBridgeStatus {
  deviceId: string;
  comPort: string;
  baudRate: number;
  bridgeConnected: boolean;
  esp32Verified: boolean;
  transportMode: TransportMode;
  firmwareVersion: string | null;
  cameraSensor: string | null;
  lastHeartbeatAt: string | null;
  lastSensorAt: string | null;
  lastEsp32FrameAt: string | null;
  lastBridgeSyncAt: string | null;
  receivedImages: number;
  serialErrors: number;
  lastError: string | null;
  pendingCommandCount: number;
}

interface InternalUsbState {
  deviceId: string;
  comPort: string;
  baudRate: number;
  bridgeConnected: boolean;
  firmwareVersion: string | null;
  cameraSensor: string | null;
  lastHeartbeatAt: string | null;
  lastSensorAt: string | null;
  lastEsp32FrameAt: string | null;
  lastBridgeSyncAt: string | null;
  receivedImages: number;
  serialErrors: number;
  lastError: string | null;
  pendingCommands: UsbQueuedCommand[];
  seenSequences: Map<string, number>;
}

const BRIDGE_SYNC_STALE_MS = 12_000;
const ESP32_USB_STALE_MS = 65_000;
const MAX_QUEUED_COMMANDS = 16;

const globalForUsb = globalThis as typeof globalThis & {
  __watchUsbState?: Map<string, InternalUsbState>;
};

const usbStates: Map<string, InternalUsbState> =
  globalForUsb.__watchUsbState ?? new Map<string, InternalUsbState>();
if (!globalForUsb.__watchUsbState) {
  globalForUsb.__watchUsbState = usbStates;
}

function getOrCreateState(deviceId: string): InternalUsbState {
  let st = usbStates.get(deviceId);
  if (!st) {
    st = {
      deviceId,
      comPort: "COM4",
      baudRate: 115200,
      bridgeConnected: false,
      firmwareVersion: null,
      cameraSensor: null,
      lastHeartbeatAt: null,
      lastSensorAt: null,
      lastEsp32FrameAt: null,
      lastBridgeSyncAt: null,
      receivedImages: 0,
      serialErrors: 0,
      lastError: null,
      pendingCommands: [],
      seenSequences: new Map(),
    };
    usbStates.set(deviceId, st);
  }
  return st;
}

export class UsbService {
  static updateFromBridge(params: {
    deviceId: string;
    comPort?: string;
    baudRate?: number;
    bridgeConnected?: boolean;
    esp32FrameReceived?: boolean;
    eventType?: string;
    firmwareVersion?: string;
    cameraSensor?: string;
    receivedImages?: number;
    serialErrors?: number;
    lastError?: string | null;
  }): UsbBridgeStatus {
    const st = getOrCreateState(params.deviceId);
    const nowIso = new Date().toISOString();

    if (params.comPort) st.comPort = params.comPort;
    if (params.baudRate) st.baudRate = params.baudRate;
    if (typeof params.bridgeConnected === "boolean") {
      st.bridgeConnected = params.bridgeConnected;
    }
    st.lastBridgeSyncAt = nowIso;

    if (params.firmwareVersion) st.firmwareVersion = params.firmwareVersion;
    if (params.cameraSensor) st.cameraSensor = params.cameraSensor;
    if (typeof params.receivedImages === "number" && params.receivedImages >= 0) {
      st.receivedImages = params.receivedImages;
    }
    if (typeof params.serialErrors === "number" && params.serialErrors >= 0) {
      st.serialErrors = params.serialErrors;
    }
    if (params.lastError !== undefined) {
      st.lastError = params.lastError;
    }

    if (params.esp32FrameReceived) {
      st.lastEsp32FrameAt = nowIso;
      if (params.eventType === "HEARTBEAT" || params.eventType === "DEVICE_STATUS") {
        st.lastHeartbeatAt = nowIso;
      }
      if (params.eventType === "SENSOR_DATA") {
        st.lastSensorAt = nowIso;
      }
    }

    return this.getStatus(params.deviceId);
  }

  static isDuplicateSequence(deviceId: string, seqKey: string): boolean {
    const st = getOrCreateState(deviceId);
    const now = Date.now();
    // Prune stale entries older than 5 minutes
    for (const [k, ts] of st.seenSequences.entries()) {
      if (now - ts > 300_000) st.seenSequences.delete(k);
    }
    if (st.seenSequences.has(seqKey)) {
      return true;
    }
    st.seenSequences.set(seqKey, now);
    return false;
  }

  static enqueueCommand(
    deviceId: string,
    cmd: UsbQueuedCommand["cmd"],
    mode?: UsbQueuedCommand["mode"]
  ): UsbQueuedCommand {
    const st = getOrCreateState(deviceId);
    const queued: UsbQueuedCommand = {
      id: crypto.randomUUID(),
      cmd,
      ...(mode ? { mode } : {}),
      createdAt: new Date().toISOString(),
    };
    st.pendingCommands.push(queued);
    if (st.pendingCommands.length > MAX_QUEUED_COMMANDS) {
      st.pendingCommands.shift();
    }
    return queued;
  }

  static drainCommands(deviceId: string): UsbQueuedCommand[] {
    const st = getOrCreateState(deviceId);
    if (st.pendingCommands.length === 0) return [];
    const drained = [...st.pendingCommands];
    st.pendingCommands = [];
    return drained;
  }

  static getStatus(deviceId: string, wifiOnline = false): UsbBridgeStatus {
    const st = getOrCreateState(deviceId);
    const now = Date.now();

    const bridgeFresh =
      st.bridgeConnected &&
      st.lastBridgeSyncAt !== null &&
      now - new Date(st.lastBridgeSyncAt).getTime() <= BRIDGE_SYNC_STALE_MS;

    const esp32Fresh =
      bridgeFresh &&
      st.lastEsp32FrameAt !== null &&
      now - new Date(st.lastEsp32FrameAt).getTime() <= ESP32_USB_STALE_MS;

    let transportMode: TransportMode = "Disconnected";
    if (esp32Fresh) {
      transportMode = "USB";
    } else if (wifiOnline) {
      transportMode = "Wi-Fi Fallback";
    }

    return {
      deviceId: st.deviceId,
      comPort: st.comPort,
      baudRate: st.baudRate,
      bridgeConnected: bridgeFresh,
      esp32Verified: esp32Fresh,
      transportMode,
      firmwareVersion: st.firmwareVersion,
      cameraSensor: st.cameraSensor,
      lastHeartbeatAt: st.lastHeartbeatAt,
      lastSensorAt: st.lastSensorAt,
      lastEsp32FrameAt: st.lastEsp32FrameAt,
      lastBridgeSyncAt: st.lastBridgeSyncAt,
      receivedImages: st.receivedImages,
      serialErrors: st.serialErrors,
      lastError: st.lastError,
      pendingCommandCount: st.pendingCommands.length,
    };
  }

  static setPreviewFrame(deviceId: string, buffer: Buffer, width = 320, height = 240): void {
    const g = globalThis as typeof globalThis & {
      __watchUsbPreviewFrames?: Map<string, { buffer: Buffer; width: number; height: number; capturedAt: number }>;
    };
    if (!g.__watchUsbPreviewFrames) {
      g.__watchUsbPreviewFrames = new Map();
    }
    g.__watchUsbPreviewFrames.set(deviceId, {
      buffer,
      width,
      height,
      capturedAt: Date.now(),
    });
  }

  static getPreviewFrame(
    deviceId: string,
    ttlMs = 10_000
  ): { buffer: Buffer; width: number; height: number; capturedAt: number } | null {
    const g = globalThis as typeof globalThis & {
      __watchUsbPreviewFrames?: Map<string, { buffer: Buffer; width: number; height: number; capturedAt: number }>;
    };
    const store = g.__watchUsbPreviewFrames;
    if (!store) return null;
    const entry = store.get(deviceId);
    if (!entry) return null;
    if (Date.now() - entry.capturedAt > ttlMs) {
      store.delete(deviceId);
      return null;
    }
    return entry;
  }

  static clearAllForTests(): void {
    usbStates.clear();
    const g = globalThis as typeof globalThis & {
      __watchUsbPreviewFrames?: Map<string, { buffer: Buffer; width: number; height: number; capturedAt: number }>;
    };
    g.__watchUsbPreviewFrames?.clear();
  }
}

