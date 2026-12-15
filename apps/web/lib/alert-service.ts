import { AlertItem, AlertType, AlertSeverity, DEFAULT_THRESHOLDS } from "@watch/shared-types";
import { getAdminFirestore, isFirebaseConfigured } from "./firebase/admin";
import { DEMO_ALERTS } from "./mock-data";
import { isDemoMode } from "./device-service";

declare global {
  var __watchInMemoryAlerts: AlertItem[] | undefined;
  var __watchLastAlertTimes: Map<string, number> | undefined;
}
const inMemoryAlerts: AlertItem[] =
  globalThis.__watchInMemoryAlerts ?? (globalThis.__watchInMemoryAlerts = []);
const lastAlertTimes: Map<string, number> =
  globalThis.__watchLastAlertTimes ?? (globalThis.__watchLastAlertTimes = new Map<string, number>());
const ALERT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minute deduplication window

export { DEFAULT_THRESHOLDS };

export class AlertService {
  static async getAlerts(limit = 50, demoOverride?: boolean): Promise<AlertItem[]> {
    const demo = demoOverride ?? isDemoMode();

    let realAlerts: AlertItem[] = [];
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      const snap = await db.collection("alerts").orderBy("timestamp", "desc").limit(limit).get();
      realAlerts = snap.docs.map((doc: { id: string; data: () => unknown }) => ({
        id: doc.id,
        ...(doc.data() as Omit<AlertItem, "id">),
      }));
    } else {
      realAlerts = [...inMemoryAlerts].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
    }

    // In Hardware Mode: return ONLY real alerts
    if (!demo) {
      return realAlerts.slice(0, limit);
    }

    // In Demo Mode: include real alerts, append marked demo alerts
    const demoList = DEMO_ALERTS.map((a) => ({ ...a, isDemo: true }));
    const combined = [...realAlerts];
    for (const d of demoList) {
      if (!combined.some((c) => c.id === d.id)) {
        combined.push(d);
      }
    }
    return combined.slice(0, limit);
  }

  static async createAlert(params: {
    type: AlertType;
    severity: AlertSeverity;
    title: string;
    message: string;
    deviceId?: string;
    deviceName?: string;
    eventId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<AlertItem | null> {
    // Deduplication check
    const dedupKey = `${params.deviceId || "global"}:${params.type}`;
    const now = Date.now();
    const lastTriggered = lastAlertTimes.get(dedupKey);

    if (lastTriggered && now - lastTriggered < ALERT_COOLDOWN_MS) {
      // Suppress spamming alerts for the same condition
      return null;
    }

    lastAlertTimes.set(dedupKey, now);

    const alert: AlertItem = {
      id: `alert-${now}-${Math.floor(Math.random() * 1000)}`,
      type: params.type,
      severity: params.severity,
      title: params.title,
      message: params.message,
      deviceId: params.deviceId,
      deviceName: params.deviceName,
      eventId: params.eventId,
      timestamp: new Date().toISOString(),
      read: false,
      metadata: params.metadata,
    };

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("alerts").doc(alert.id).set(alert);
    } else {
      inMemoryAlerts.unshift(alert);
      if (inMemoryAlerts.length > 200) {
        inMemoryAlerts.pop();
      }
    }

    return alert;
  }

  static async markAsRead(alertId: string): Promise<boolean> {
    if (isDemoMode()) {
      const a = DEMO_ALERTS.find((item) => item.id === alertId);
      if (a) a.read = true;
      return true;
    }

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("alerts").doc(alertId).update({ read: true });
      return true;
    }

    const item = inMemoryAlerts.find((a) => a.id === alertId);
    if (item) {
      item.read = true;
      return true;
    }
    return false;
  }

  static async checkSensorThresholds(deviceId: string, temp: number, humidity: number): Promise<boolean> {
    let triggered = false;

    if (temp >= DEFAULT_THRESHOLDS.tempHigh) {
      await this.createAlert({
        type: "temp_high",
        severity: "warning",
        title: "High Temperature Warning",
        message: `Device ${deviceId} recorded ${temp}°C, exceeding maximum threshold of ${DEFAULT_THRESHOLDS.tempHigh}°C.`,
        deviceId,
      });
      triggered = true;
    } else if (temp <= DEFAULT_THRESHOLDS.tempLow) {
      await this.createAlert({
        type: "temp_low",
        severity: "warning",
        title: "Freezing Condition Alert",
        message: `Device ${deviceId} recorded ${temp}°C, below freezing threshold of ${DEFAULT_THRESHOLDS.tempLow}°C.`,
        deviceId,
      });
      triggered = true;
    }

    if (humidity >= DEFAULT_THRESHOLDS.humidityHigh) {
      await this.createAlert({
        type: "humidity_high",
        severity: "info",
        title: "High Relative Humidity",
        message: `Device ${deviceId} recorded ${humidity}% RH. Condensation may affect camera lens.`,
        deviceId,
      });
      triggered = true;
    } else if (humidity <= DEFAULT_THRESHOLDS.humidityLow) {
      await this.createAlert({
        type: "humidity_low",
        severity: "warning",
        title: "Extreme Aridity Warning",
        message: `Device ${deviceId} recorded ${humidity}% RH, indicating extreme wildfire risk in the sector.`,
        deviceId,
      });
      triggered = true;
    }

    return triggered;
  }
}
