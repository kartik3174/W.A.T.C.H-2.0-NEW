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

  static validateWebhookUrl(rawUrl: string): { valid: boolean; error?: string } {
    if (!rawUrl || typeof rawUrl !== "string") {
      return { valid: false, error: "Webhook URL must be a non-empty string." };
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return { valid: false, error: "Invalid webhook URL format." };
    }

    if (parsed.username || parsed.password) {
      return { valid: false, error: "Webhook URLs with embedded credentials are forbidden." };
    }

    const allowlist = (process.env.ALERT_WEBHOOK_ALLOWLIST || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const hostLower = parsed.hostname.toLowerCase();
    const isAllowlisted = allowlist.includes(hostLower);

    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isAllowlisted)) {
      return { valid: false, error: "Webhook URL must use HTTPS unless explicitly allowlisted." };
    }

    if (!isAllowlisted) {
      if (
        hostLower === "localhost" ||
        hostLower.endsWith(".local") ||
        hostLower.endsWith(".internal") ||
        hostLower === "metadata.google.internal" ||
        hostLower === "::1" ||
        hostLower.startsWith("fe80:") ||
        hostLower.startsWith("fc") ||
        hostLower.startsWith("fd")
      ) {
        return { valid: false, error: "Webhook target points to a forbidden local or internal host." };
      }

      const ipv4Match = hostLower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
      if (ipv4Match) {
        const oct = [1, 2, 3, 4].map((i) => parseInt(ipv4Match[i], 10));
        if (oct.some((o) => o < 0 || o > 255)) {
          return { valid: false, error: "Invalid IPv4 address in webhook URL." };
        }
        const isBlockedIp =
          oct[0] === 0 ||
          oct[0] === 10 ||
          oct[0] === 127 ||
          (oct[0] === 169 && oct[1] === 254) ||
          (oct[0] === 172 && oct[1] >= 16 && oct[1] <= 31) ||
          (oct[0] === 192 && oct[1] === 168) ||
          oct[0] >= 224;
        if (isBlockedIp) {
          return {
            valid: false,
            error: "Webhook target IP belongs to a private, loopback, link-local, or metadata range.",
          };
        }
      }
    }

    return { valid: true };
  }

  static getExternalConfig(): {
    enabled: boolean;
    minConfidence: number;
    allowedSpecies: string[];
    webhookUrl: string;
    telegramConfigured: boolean;
    webhookConfigured: boolean;
  } {
    const g = globalThis as typeof globalThis & {
      __watchExternalAlertConfig?: {
        enabled: boolean;
        minConfidence: number;
        allowedSpecies: string[];
        webhookUrl: string;
      };
    };

    if (!g.__watchExternalAlertConfig) {
      const envConf = parseFloat(process.env.ALERT_MIN_CONFIDENCE || "0.6");
      const minConfidence = Number.isFinite(envConf) && envConf >= 0 && envConf <= 1 ? envConf : 0.6;
      const envSpecies = (process.env.ALERT_ALLOWED_SPECIES || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const envWebhook = (process.env.ALERT_WEBHOOK_URL || "").trim();

      g.__watchExternalAlertConfig = {
        enabled: true,
        minConfidence,
        allowedSpecies: envSpecies,
        webhookUrl: envWebhook,
      };
    }

    const cfg = g.__watchExternalAlertConfig;
    const hasTelegram = Boolean(
      (process.env.TELEGRAM_BOT_TOKEN || "").trim() && (process.env.TELEGRAM_CHAT_ID || "").trim()
    );
    const hasWebhook = Boolean(cfg.webhookUrl && this.validateWebhookUrl(cfg.webhookUrl).valid);

    return {
      ...cfg,
      telegramConfigured: hasTelegram,
      webhookConfigured: hasWebhook,
    };
  }

  static getPublicExternalSettings() {
    const cfg = this.getExternalConfig();
    const chatId = (process.env.TELEGRAM_CHAT_ID || "").trim();
    let webhookUrlMasked: string | null = null;
    if (cfg.webhookUrl) {
      try {
        const u = new URL(cfg.webhookUrl);
        webhookUrlMasked = `${u.protocol}//${u.host}/***`;
      } catch {
        webhookUrlMasked = "***";
      }
    }
    return {
      enabled: cfg.enabled,
      minConfidence: cfg.minConfidence,
      allowedSpecies: cfg.allowedSpecies,
      telegramConfigured: cfg.telegramConfigured,
      telegramChatIdMasked: chatId ? `***${chatId.slice(-4)}` : null,
      webhookConfigured: cfg.webhookConfigured,
      webhookUrlMasked,
    };
  }

  static updateExternalConfig(params: {
    enabled?: boolean;
    minConfidence?: number;
    allowedSpecies?: string[];
    webhookUrl?: string;
  }): { ok: boolean; error?: string } {
    if (params.webhookUrl !== undefined && params.webhookUrl.trim() !== "") {
      const check = this.validateWebhookUrl(params.webhookUrl);
      if (!check.valid) {
        return { ok: false, error: check.error };
      }
    }

    const current = this.getExternalConfig();
    const g = globalThis as typeof globalThis & {
      __watchExternalAlertConfig?: {
        enabled: boolean;
        minConfidence: number;
        allowedSpecies: string[];
        webhookUrl: string;
      };
    };

    g.__watchExternalAlertConfig = {
      enabled: params.enabled ?? current.enabled,
      minConfidence:
        params.minConfidence !== undefined
          ? Math.max(0, Math.min(1, params.minConfidence))
          : current.minConfidence,
      allowedSpecies:
        params.allowedSpecies !== undefined
          ? params.allowedSpecies.map((s) => s.trim().toLowerCase()).filter(Boolean)
          : current.allowedSpecies,
      webhookUrl: params.webhookUrl !== undefined ? params.webhookUrl.trim() : current.webhookUrl,
    };

    return { ok: true };
  }

  static shouldDispatchExternalAlert(alert: AlertItem): boolean {
    const cfg = this.getExternalConfig();
    if (!cfg.enabled) return false;

    if (alert.type === "wildlife_detected") {
      const confidence =
        typeof alert.metadata?.confidence === "number" ? alert.metadata.confidence : 1;
      if (confidence < cfg.minConfidence) {
        return false;
      }
      if (cfg.allowedSpecies.length > 0) {
        const label = String(alert.metadata?.label || "").trim().toLowerCase();
        if (!label || !cfg.allowedSpecies.includes(label)) {
          return false;
        }
      }
      return true;
    }

    return alert.severity === "critical" || alert.severity === "warning";
  }

  static async dispatchExternalNotifications(alert: AlertItem): Promise<{
    telegramSent: boolean;
    webhookSent: boolean;
  }> {
    const result = { telegramSent: false, webhookSent: false };
    if (!this.shouldDispatchExternalAlert(alert)) {
      return result;
    }

    const cfg = this.getExternalConfig();
    const botToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
    const chatId = (process.env.TELEGRAM_CHAT_ID || "").trim();

    if (botToken && chatId) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const text = `[W.A.T.C.H ${alert.severity.toUpperCase()}] ${alert.title}\n${alert.message}${
          alert.deviceId ? `\nNode: ${alert.deviceId}` : ""
        }`;
        const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text }),
          signal: controller.signal,
        });
        result.telegramSent = res.ok;
      } catch (err) {
        console.warn("[AlertService] Telegram dispatch failed:", err instanceof Error ? err.message : "error");
      } finally {
        clearTimeout(timer);
      }
    }

    if (cfg.webhookUrl && this.validateWebhookUrl(cfg.webhookUrl).valid) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(cfg.webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: alert.id,
            type: alert.type,
            severity: alert.severity,
            title: alert.title,
            message: alert.message,
            deviceId: alert.deviceId,
            deviceName: alert.deviceName,
            eventId: alert.eventId,
            timestamp: alert.timestamp,
            metadata: alert.metadata,
          }),
          signal: controller.signal,
        });
        result.webhookSent = res.ok;
      } catch (err) {
        console.warn("[AlertService] Webhook dispatch failed:", err instanceof Error ? err.message : "error");
      } finally {
        clearTimeout(timer);
      }
    }

    return result;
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

    // Non-blocking external push dispatch
    void this.dispatchExternalNotifications(alert).catch(() => {});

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
