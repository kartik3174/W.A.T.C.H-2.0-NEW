import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { AlertService } from "../lib/alert-service";
import { GET as getAlertSettings, PUT as putAlertSettings } from "../app/api/alerts/settings/route";
import { GET as exportCsv, escapeCsvCell } from "../app/api/analytics/export/route";
import { GET as exportZip } from "../app/api/events/export/route";
import { SensorService } from "../lib/sensor-service";
import { EventService } from "../lib/event-service";
import { createSessionToken } from "../lib/auth-service";

function makeCookie(role: "administrator" | "operator" | "viewer") {
  const token = createSessionToken({
    uid: `usr-${role}-u4`,
    email: `${role}@watch.local`,
    displayName: `Test ${role}`,
    role,
  });
  return `watch_session=${token}`;
}

describe("Update #4: External Push Alerts, CSV Telemetry Export, and Snapshot ZIP Export", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.SESSION_SECRET = "test-session-secret-that-is-over-32-chars-long";
    AlertService.updateExternalConfig({
      enabled: true,
      minConfidence: 0.7,
      allowedSpecies: [],
      webhookUrl: "",
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe("External Push Alerting & SSRF Guards", () => {
    it("blocks private, loopback, link-local, metadata, non-HTTPS, and credentialed webhook URLs", () => {
      expect(AlertService.validateWebhookUrl("https://hooks.example.com/alert").valid).toBe(true);
      expect(AlertService.validateWebhookUrl("http://hooks.example.com/alert").valid).toBe(false);
      expect(AlertService.validateWebhookUrl("https://127.0.0.1/hook").valid).toBe(false);
      expect(AlertService.validateWebhookUrl("https://169.254.169.254/latest/meta-data").valid).toBe(false);
      expect(AlertService.validateWebhookUrl("https://10.0.0.5/hook").valid).toBe(false);
      expect(AlertService.validateWebhookUrl("https://192.168.1.50/hook").valid).toBe(false);
      expect(AlertService.validateWebhookUrl("https://localhost:8443/hook").valid).toBe(false);
      expect(AlertService.validateWebhookUrl("https://user:pass@hooks.example.com/hook").valid).toBe(false);
    });

    it("filters low-confidence and non-allowlisted species and tolerates network errors cleanly", async () => {
      process.env.TELEGRAM_BOT_TOKEN = "123456:SECRET_TELEGRAM_TOKEN_NEVER_EXPOSE";
      process.env.TELEGRAM_CHAT_ID = "987654321";
      AlertService.updateExternalConfig({
        enabled: true,
        minConfidence: 0.75,
        allowedSpecies: ["tiger", "leopard"],
        webhookUrl: "https://hooks.example.com/watch",
      });

      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 })
      );

      // Low confidence wildlife alert must be suppressed
      const lowRes = await AlertService.dispatchExternalNotifications({
        id: "a1",
        type: "wildlife_detected",
        severity: "info",
        title: "Wildlife Sighted: TIGER",
        message: "Low conf",
        timestamp: new Date().toISOString(),
        read: false,
        metadata: { label: "tiger", confidence: 0.5 },
      });
      expect(lowRes).toEqual({ telegramSent: false, webhookSent: false });
      expect(fetchSpy).not.toHaveBeenCalled();

      // Species outside allowedSpecies must be suppressed
      const wrongSpecies = await AlertService.dispatchExternalNotifications({
        id: "a2",
        type: "wildlife_detected",
        severity: "info",
        title: "Wildlife Sighted: DEER",
        message: "Not in filter",
        timestamp: new Date().toISOString(),
        read: false,
        metadata: { label: "deer", confidence: 0.95 },
      });
      expect(wrongSpecies).toEqual({ telegramSent: false, webhookSent: false });

      // Matching high-confidence species dispatches to Telegram + Webhook
      const okRes = await AlertService.dispatchExternalNotifications({
        id: "a3",
        type: "wildlife_detected",
        severity: "info",
        title: "Wildlife Sighted: TIGER",
        message: "High conf",
        deviceId: "WATCH-CAM-001",
        timestamp: new Date().toISOString(),
        read: false,
        metadata: { label: "tiger", confidence: 0.92 },
      });
      expect(okRes).toEqual({ telegramSent: true, webhookSent: true });
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      // Network failure during dispatch must not throw
      fetchSpy.mockRejectedValue(new Error("ECONNREFUSED"));
      const errRes = await AlertService.dispatchExternalNotifications({
        id: "a4",
        type: "temp_high",
        severity: "critical",
        title: "Critical Temp",
        message: "Overheat",
        timestamp: new Date().toISOString(),
        read: false,
      });
      expect(errRes).toEqual({ telegramSent: false, webhookSent: false });
    });

    it("protects /api/alerts/settings with RBAC, masks secrets, and rejects SSRF webhook URLs", async () => {
      process.env.TELEGRAM_BOT_TOKEN = "999999:SUPER_SECRET_BOT_TOKEN";
      process.env.TELEGRAM_CHAT_ID = "12345678";

      const unauth = await getAlertSettings(new NextRequest("http://localhost:3000/api/alerts/settings"));
      expect(unauth.status).toBe(401);

      const viewerGet = await getAlertSettings(
        new NextRequest("http://localhost:3000/api/alerts/settings", {
          headers: { Cookie: makeCookie("viewer") },
        })
      );
      expect(viewerGet.status).toBe(200);
      const settingsBody = await viewerGet.text();
      expect(settingsBody).not.toContain("SUPER_SECRET_BOT_TOKEN");
      expect(settingsBody).toContain("***5678");

      const viewerPut = await putAlertSettings(
        new NextRequest("http://localhost:3000/api/alerts/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json", Cookie: makeCookie("viewer") },
          body: JSON.stringify({ minConfidence: 0.8 }),
        })
      );
      expect(viewerPut.status).toBe(403);

      const ssrfPut = await putAlertSettings(
        new NextRequest("http://localhost:3000/api/alerts/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json", Cookie: makeCookie("operator") },
          body: JSON.stringify({ webhookUrl: "http://169.254.169.254/latest/meta-data" }),
        })
      );
      expect(ssrfPut.status).toBe(400);
    });
  });

  describe("CSV Telemetry Export (/api/analytics/export)", () => {
    it("escapes CSV quotes and neutralizes spreadsheet formula injection", () => {
      expect(escapeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
      expect(escapeCsvCell("+1+1")).toBe("'+1+1");
      expect(escapeCsvCell("-2+3")).toBe("'-2+3");
      expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
      expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    });

    it("enforces authentication and exports telemetry CSV cleanly", async () => {
      const unauth = await exportCsv(new NextRequest("http://localhost:3000/api/analytics/export"));
      expect(unauth.status).toBe(401);

      const badId = await exportCsv(
        new NextRequest("http://localhost:3000/api/analytics/export?deviceId=../bad", {
          headers: { Cookie: makeCookie("viewer") },
        })
      );
      expect(badId.status).toBe(400);

      await SensorService.ingestReading({
        deviceId: "WATCH-CAM-001",
        temperature: 29.5,
        humidity: 44.0,
        isValid: true,
      });

      const res = await exportCsv(
        new NextRequest("http://localhost:3000/api/analytics/export?deviceId=WATCH-CAM-001&limit=10", {
          headers: { Cookie: makeCookie("viewer") },
        })
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/csv");
      const csv = await res.text();
      expect(csv).toContain("timestamp,deviceId,temperature_c,humidity_percent");
      expect(csv).toContain("WATCH-CAM-001,29.5,44");
    });
  });

  describe("Snapshot ZIP Export (/api/events/export)", () => {
    it("enforces authentication, validates identifiers, and builds a valid ZIP archive", async () => {
      const unauth = await exportZip(new NextRequest("http://localhost:3000/api/events/export"));
      expect(unauth.status).toBe(401);

      const badEventId = await exportZip(
        new NextRequest("http://localhost:3000/api/events/export?eventId=../../etc/passwd", {
          headers: { Cookie: makeCookie("viewer") },
        })
      );
      expect(badEventId.status).toBe(400);

      const fakeJpeg = Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        Buffer.alloc(48, 0x33),
        Buffer.from([0xff, 0xd9]),
      ]);
      const snap = await EventService.saveManualSnapshot({
        deviceId: "WATCH-CAM-001",
        imageBuffer: fakeJpeg,
        temperature: 28.1,
        humidity: 47.0,
      });

      const res = await exportZip(
        new NextRequest(`http://localhost:3000/api/events/export?eventId=${snap.eventId}`, {
          headers: { Cookie: makeCookie("viewer") },
        })
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/zip");
      const buf = Buffer.from(await res.arrayBuffer());
      // PKZIP local file header signature (PK\x03\x04) + manifest.json entry
      expect(buf.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
      expect(buf.toString("utf8")).toContain("manifest.json");
      expect(buf.toString("utf8")).toContain(snap.eventId);
    });
  });
});

