import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { createSessionToken } from "../lib/auth-service";
import { middleware } from "../middleware";
import { GET as snapshotGetHandler } from "../app/api/camera/snapshot/route";
import { GET as streamGetHandler } from "../app/api/camera/stream/route";
import { GET as sensorsLatestHandler } from "../app/api/sensors/latest/route";
import { GET as devicesHandler } from "../app/api/devices/route";
import { GET as deviceSensorsHandler } from "../app/api/devices/[deviceId]/sensors/route";
import { GET as deviceStatusHandler } from "../app/api/devices/[deviceId]/status/route";
import { GET as eventsHandler } from "../app/api/events/route";
import { GET as eventDetailHandler } from "../app/api/events/[eventId]/route";
import { GET as analyticsEnvHandler } from "../app/api/analytics/environment/route";
import { GET as analyticsSummaryHandler } from "../app/api/analytics/summary/route";
import { register as instrumentationRegister } from "../instrumentation";

describe("Phase 1 P0 Security Hardening Verification", () => {
  const originalEnv = { ...process.env };

  const viewerToken = createSessionToken({
    uid: "usr-viewer-p0",
    email: "viewer@watch.conservation",
    displayName: "Viewer P0",
    role: "viewer",
  });

  const operatorToken = createSessionToken({
    uid: "usr-op-p0",
    email: "op@watch.conservation",
    displayName: "Operator P0",
    role: "operator",
  });

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe("SEC-002 & SEC-009: Edge Middleware Hardening", () => {
    it("blocks unauthenticated requests to /api/camera/snapshot, /api/camera/stream, and /api/sensors/latest", async () => {
      const paths = [
        "http://localhost:3000/api/camera/snapshot?ip=10.101.3.205",
        "http://localhost:3000/api/camera/stream?ip=10.101.3.205&port=81",
        "http://localhost:3000/api/sensors/latest?deviceId=WATCH-CAM-001",
      ];

      for (const url of paths) {
        const res = await middleware(new NextRequest(url));
        expect(res.status).toBe(401);
      }
    });

    it("fails closed with 500 ConfigurationError in production when SESSION_SECRET is unset or default", async () => {
      (process.env as any).NODE_ENV = "production";
      delete process.env.SESSION_SECRET;

      const req = new NextRequest("http://localhost:3000/api/sensors/latest", {
        headers: { Cookie: `watch_session=${viewerToken}` },
      });
      const res = await middleware(req);
      expect(res.status).toBe(500);

      process.env.SESSION_SECRET = "watch-session-secret-change-in-production-salt-9812739";
      const resDefault = await middleware(req);
      expect(resDefault.status).toBe(500);
    });

    it("rejects forged session signatures with 401", async () => {
      const tampered = `${viewerToken.slice(0, -4)}AAAA`;
      const req = new NextRequest("http://localhost:3000/api/devices", {
        headers: { Cookie: `watch_session=${tampered}` },
      });
      const res = await middleware(req);
      expect(res.status).toBe(401);
    });
  });

  describe("SEC-001 & SEC-004: Camera Snapshot & Stream SSRF Protection", () => {
    it("GET /api/camera/snapshot requires authentication (401)", async () => {
      const req = new NextRequest("http://localhost:3000/api/camera/snapshot?ip=10.101.3.205");
      const res = await snapshotGetHandler(req);
      expect(res.status).toBe(401);
    });

    it("GET /api/camera/snapshot forbids viewer role from ?save=true (403)", async () => {
      const req = new NextRequest("http://localhost:3000/api/camera/snapshot?ip=10.101.3.205&save=true", {
        headers: { Cookie: `watch_session=${viewerToken}` },
      });
      const res = await snapshotGetHandler(req);
      expect(res.status).toBe(403);
    });

    it("GET /api/camera/snapshot rejects unregistered external and LAN IPs (403)", async () => {
      for (const ip of ["8.8.8.8", "192.168.1.99", "169.254.169.254"]) {
        const req = new NextRequest(`http://localhost:3000/api/camera/snapshot?ip=${ip}`, {
          headers: { Cookie: `watch_session=${operatorToken}` },
        });
        const res = await snapshotGetHandler(req);
        expect([400, 403]).toContain(res.status);
      }
    });

    it("GET /api/camera/stream requires authentication (401)", async () => {
      const req = new NextRequest("http://localhost:3000/api/camera/stream?ip=10.101.3.205&port=81");
      const res = await streamGetHandler(req);
      expect(res.status).toBe(401);
    });

    it("GET /api/camera/stream locks port strictly to 81 (400 on other ports)", async () => {
      const req = new NextRequest("http://localhost:3000/api/camera/stream?ip=10.101.3.205&port=6379", {
        headers: { Cookie: `watch_session=${viewerToken}` },
      });
      const res = await streamGetHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("InvalidPort");
    });

    it("GET /api/camera/stream rejects unregistered IPs (403)", async () => {
      const req = new NextRequest("http://localhost:3000/api/camera/stream?ip=8.8.8.8&port=81", {
        headers: { Cookie: `watch_session=${viewerToken}` },
      });
      const res = await streamGetHandler(req);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.error).toBe("UnregisteredTarget");
    });
  });

  describe("SEC-009 & SEC-014: Route-Level Auth & Startup Validation", () => {
    it("enforces authentication directly inside dashboard GET route handlers", async () => {
      const checks = [
        sensorsLatestHandler(new Request("http://localhost:3000/api/sensors/latest")),
        devicesHandler(new Request("http://localhost:3000/api/devices")),
        deviceSensorsHandler(new Request("http://localhost:3000/api/devices/WATCH-CAM-001/sensors"), {
          params: Promise.resolve({ deviceId: "WATCH-CAM-001" }),
        }),
        deviceStatusHandler(new Request("http://localhost:3000/api/devices/WATCH-CAM-001/status"), {
          params: Promise.resolve({ deviceId: "WATCH-CAM-001" }),
        }),
        eventsHandler(new Request("http://localhost:3000/api/events")),
        eventDetailHandler(new Request("http://localhost:3000/api/events/EVT-1"), {
          params: Promise.resolve({ eventId: "EVT-1" }),
        }),
        analyticsEnvHandler(new Request("http://localhost:3000/api/analytics/environment")),
        analyticsSummaryHandler(new Request("http://localhost:3000/api/analytics/summary")),
      ];

      const results = await Promise.all(checks);
      for (const res of results) {
        expect(res.status).toBe(401);
      }
    });

    it("rejects invalid path-like identifiers on dynamic device and event routes (400)", async () => {
      const r1 = await deviceSensorsHandler(
        new Request("http://localhost:3000/api/devices/bad/sensors", {
          headers: { Cookie: `watch_session=${viewerToken}` },
        }),
        { params: Promise.resolve({ deviceId: "../etc" }) }
      );
      expect(r1.status).toBe(400);

      const r2 = await eventDetailHandler(
        new Request("http://localhost:3000/api/events/bad", {
          headers: { Cookie: `watch_session=${viewerToken}` },
        }),
        { params: Promise.resolve({ eventId: "evt/../../secret" }) }
      );
      expect(r2.status).toBe(400);
    });

    it("instrumentation register() invokes assertValidEnvironment and throws on invalid production env", async () => {
      (process.env as any).NODE_ENV = "production";
      process.env.NEXT_RUNTIME = "nodejs";
      delete process.env.NEXT_PHASE;
      delete process.env.SESSION_SECRET;
      delete process.env.API_DEVICE_TOKEN;

      await expect(instrumentationRegister()).rejects.toThrow("Application startup halted");
    });
  });
});

