import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { validateEnvironment } from "../lib/env";
import {
  getSessionSecret,
  createSessionToken,
  verifySessionToken,
  isStrongPassword,
  AuthService,
} from "../lib/auth-service";
import { DeviceService } from "../lib/device-service";
import { checkRateLimit, resetRateLimits } from "../lib/rate-limiter";
import { GET as adminGetHandler, POST as adminPostHandler, PATCH as adminPatchHandler } from "../app/api/admin/users/route";
import { PATCH as devicePatchHandler } from "../app/api/devices/[deviceId]/route";
import { PATCH as alertPatchHandler } from "../app/api/alerts/route";
import { GET as imageServeHandler } from "../app/api/images/serve/route";
import { POST as imageUploadHandler } from "../app/api/images/upload/route";
import { POST as aiDetectHandler } from "../app/api/ai/detect/route";

describe("W.A.T.C.H. v2.0 - Security Regression Test Suite", () => {
  const originalEnv = { ...process.env };

  const adminToken = createSessionToken({
    uid: "usr-admin-sec",
    email: "admin@watch.conservation",
    displayName: "Admin Sec",
    role: "administrator",
  });

  const operatorToken = createSessionToken({
    uid: "usr-operator-sec",
    email: "operator@watch.conservation",
    displayName: "Operator Sec",
    role: "operator",
  });

  const viewerToken = createSessionToken({
    uid: "usr-viewer-sec",
    email: "viewer@watch.conservation",
    displayName: "Viewer Sec",
    role: "viewer",
  });

  beforeEach(() => {
    resetRateLimits();
    AuthService.initializeBootstrapAccounts();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  // =========================================================================
  // TASK 1 & 2: Environment & Secret Validation
  // =========================================================================
  describe("Task 1 & 2: Environment & Secret Validation", () => {
    it("rejects missing SESSION_SECRET in production mode", () => {
      const res = validateEnvironment({
        NODE_ENV: "production",
        API_DEVICE_TOKEN: "a_valid_32_character_token_1234567890",
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("SESSION_SECRET is required"))).toBe(true);
    });

    it("rejects known insecure default SESSION_SECRET in production mode", () => {
      const res = validateEnvironment({
        NODE_ENV: "production",
        SESSION_SECRET: "watch-session-secret-change-in-production-salt-9812739",
        API_DEVICE_TOKEN: "a_valid_32_character_token_1234567890",
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("known insecure default"))).toBe(true);
    });

    it("rejects known placeholder API_DEVICE_TOKEN in hardware / production mode", () => {
      const res = validateEnvironment({
        NODE_ENV: "production",
        SESSION_SECRET: "a_super_secure_unique_production_session_secret_32_chars",
        API_DEVICE_TOKEN: "your_secure_device_token_here_replace_in_production",
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("API_DEVICE_TOKEN is set to a known placeholder"))).toBe(true);
    });

    it("passes validation with valid, strong unique production configuration", () => {
      const res = validateEnvironment({
        NODE_ENV: "production",
        SESSION_SECRET: "a_super_secure_unique_production_session_secret_32_chars",
        API_DEVICE_TOKEN: "device_auth_token_unique_strong_2026",
      });
      expect(res.valid).toBe(true);
      expect(res.errors.length).toBe(0);
    });

    it("getSessionSecret() throws in production if unset or default", () => {
      (process.env as any).NODE_ENV = "production";
      delete process.env.SESSION_SECRET;
      expect(() => getSessionSecret()).toThrow("Insecure or missing SESSION_SECRET in production");

      process.env.SESSION_SECRET = "watch-session-secret-change-in-production-salt-9812739";
      expect(() => getSessionSecret()).toThrow("Insecure or missing SESSION_SECRET in production");
    });
  });

  // =========================================================================
  // TASK 4 & 17: Authentication & Tamper-Proof Sessions & Password Policy
  // =========================================================================
  describe("Task 4 & 17: Authentication & Session Verification", () => {
    it("rejects forged or tampered session token signatures", () => {
      const parts = adminToken.split(".");
      const forgedToken = `${parts[0]}.forgedSignatureHexValue999`;
      expect(verifySessionToken(forgedToken)).toBeNull();
    });

    it("rejects expired session tokens", () => {
      // Create session expired 10 minutes ago
      const expiredToken = createSessionToken(
        {
          uid: "usr-expired",
          email: "expired@watch.local",
          displayName: "Expired User",
          role: "viewer",
        },
        -600
      );
      expect(verifySessionToken(expiredToken)).toBeNull();
    });

    it("enforces strong password policy in isStrongPassword()", () => {
      expect(isStrongPassword("short").valid).toBe(false);
      expect(isStrongPassword("alllowercase123!").valid).toBe(false);
      expect(isStrongPassword("ALLUPPERCASE123!").valid).toBe(false);
      expect(isStrongPassword("NoSpecialOrNumber").valid).toBe(false);
      expect(isStrongPassword("StrongPass#2026!").valid).toBe(true);
    });

    it("does not seed default bootstrap accounts with known passwords in production", async () => {
      (process.env as any).NODE_ENV = "production";
      process.env.SESSION_SECRET = "a_super_secure_unique_production_session_secret_32_chars";
      delete process.env.INITIAL_ADMIN_EMAIL;
      delete process.env.INITIAL_ADMIN_PASSWORD;

      AuthService.resetUsersForTesting();
      AuthService.initializeBootstrapAccounts();
      // Should not be able to log in with hardcoded default operator
      await expect(
        AuthService.authenticateUser("operator@watch.conservation", "FieldOperator#2026!")
      ).rejects.toThrow("Invalid credentials");
    });
  });

  // =========================================================================
  // TASK 3 & 5: Role-Based Access Control (RBAC) & Route Protection
  // =========================================================================
  describe("Task 3 & 5: Privileged Routes & RBAC Enforcement", () => {
    it("GET /api/admin/users: blocks unauthenticated requests with 401", async () => {
      const req = new Request("http://localhost:3000/api/admin/users");
      const res = await adminGetHandler(req);
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toBe("Unauthorized");
    });

    it("GET /api/admin/users: blocks operators and viewers with 403", async () => {
      const opReq = new Request("http://localhost:3000/api/admin/users", {
        headers: { Cookie: `watch_session=${operatorToken}` },
      });
      const opRes = await adminGetHandler(opReq);
      expect(opRes.status).toBe(403);

      const viewReq = new Request("http://localhost:3000/api/admin/users", {
        headers: { Cookie: `watch_session=${viewerToken}` },
      });
      const viewRes = await adminGetHandler(viewReq);
      expect(viewRes.status).toBe(403);
    });

    it("GET /api/admin/users: allows administrators with 200", async () => {
      const adminReq = new Request("http://localhost:3000/api/admin/users", {
        headers: { Cookie: `watch_session=${adminToken}` },
      });
      const adminRes = await adminGetHandler(adminReq);
      expect(adminRes.status).toBe(200);
      const body = await adminRes.json();
      expect(body.success).toBe(true);
    });

    it("POST /api/admin/users: rejects weak password when provisioning user", async () => {
      const req = new Request("http://localhost:3000/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `watch_session=${adminToken}`,
        },
        body: JSON.stringify({
          email: "newuser@watch.conservation",
          displayName: "New User",
          role: "operator",
          password: "weak",
        }),
      });
      const res = await adminPostHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("WeakPassword");
    });

    it("PATCH /api/admin/users: prevents administrator from disabling own account", async () => {
      const req = new Request("http://localhost:3000/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: `watch_session=${adminToken}`,
        },
        body: JSON.stringify({
          email: "admin@watch.conservation",
          disabled: true,
        }),
      });
      const res = await adminPatchHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("OperationForbidden");
    });

    it("PATCH /api/devices/[deviceId]: blocks viewers from modifying device names", async () => {
      const req = new Request("http://localhost:3000/api/devices/WATCH-CAM-001", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: `watch_session=${viewerToken}`,
        },
        body: JSON.stringify({ deviceName: "Malicious Rename" }),
      });
      const res = await devicePatchHandler(req, { params: Promise.resolve({ deviceId: "WATCH-CAM-001" }) });
      expect(res.status).toBe(403);
    });

    it("PATCH /api/devices/[deviceId]: allows operators and administrators to update device", async () => {
      await DeviceService.registerDevice({
        deviceId: "WATCH-CAM-001",
        deviceName: "Old Camera Name",
      });

      const req = new Request("http://localhost:3000/api/devices/WATCH-CAM-001", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: `watch_session=${operatorToken}`,
        },
        body: JSON.stringify({ deviceName: "North Ridge Cam" }),
      });
      const res = await devicePatchHandler(req, { params: Promise.resolve({ deviceId: "WATCH-CAM-001" }) });
      expect(res.status).toBe(200);
    });

    it("PATCH /api/alerts: blocks unauthenticated requests with 401", async () => {
      const req = new Request("http://localhost:3000/api/alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId: "alert-123" }),
      });
      const res = await alertPatchHandler(req);
      expect(res.status).toBe(401);
    });
  });

  // =========================================================================
  // TASK 6 & 15: Secure Image Storage & Path Traversal Prevention
  // =========================================================================
  describe("Task 6 & 15: Image Storage & Retrieval Security", () => {
    it("GET /api/images/serve: blocks unauthenticated image access with 401", async () => {
      const req = new Request("http://localhost:3000/api/images/serve?deviceId=WATCH-CAM-001&eventId=EVT-001");
      const res = await imageServeHandler(req);
      expect(res.status).toBe(401);
    });

    it("GET /api/images/serve: rejects path traversal attempts in deviceId or eventId", async () => {
      const req = new Request(
        "http://localhost:3000/api/images/serve?deviceId=../../etc&eventId=passwd",
        { headers: { Cookie: `watch_session=${viewerToken}` } }
      );
      const res = await imageServeHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("Invalid identifier");
    });

    it("GET /api/images/serve: rejects non-allowlisted file extensions (.sh, .exe, .php)", async () => {
      const req = new Request(
        "http://localhost:3000/api/images/serve?deviceId=WATCH-CAM-001&eventId=EVT-001&ext=php",
        { headers: { Cookie: `watch_session=${viewerToken}` } }
      );
      const res = await imageServeHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("InvalidExtension");
    });

    it("POST /api/images/upload: rejects oversized payloads exceeding limit with 413", async () => {
      process.env.API_DEVICE_TOKEN = "test-token";
      const oversizedB64 = "A".repeat(8 * 1024 * 1024); // 8MB payload
      const req = new Request("http://localhost:3000/api/images/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Token": "test-token",
        },
        body: JSON.stringify({
          deviceId: "WATCH-CAM-001",
          eventId: "EVT-OVERSIZE",
          imageBase64: oversizedB64,
        }),
      });

      const res = await imageUploadHandler(req);
      expect(res.status).toBe(413);
    });
  });

  // =========================================================================
  // TASK 8: Rate Limiting & Abuse Prevention
  // =========================================================================
  describe("Task 8: Rate Limiting", () => {
    it("blocks rapid excess requests exceeding configured sliding window limit", () => {
      const client = "client-test-rate-limit";
      const config = { maxRequests: 3, windowSeconds: 60, prefix: "test_limit" };

      expect(checkRateLimit(client, config).allowed).toBe(true);
      expect(checkRateLimit(client, config).allowed).toBe(true);
      expect(checkRateLimit(client, config).allowed).toBe(true);

      // 4th request must be blocked
      const blocked = checkRateLimit(client, config);
      expect(blocked.allowed).toBe(false);
      expect(blocked.remaining).toBe(0);
      expect(blocked.resetSeconds).toBeGreaterThan(0);
    });

    it("POST /api/ai/detect: enforces rate limiting with 429 when threshold exceeded", async () => {
      // Send 61 requests to trigger rate limit (limit is 60/min)
      let lastRes: Response | null = null;
      for (let i = 0; i < 62; i++) {
        const req = new Request("http://localhost:3000/api/ai/detect", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "10.99.88.77",
          },
          body: JSON.stringify({ deviceId: "WATCH-CAM-001", simulatePassage: "woman" }),
        });
        lastRes = await aiDetectHandler(req);
        if (lastRes.status === 429) break;
      }

      expect(lastRes?.status).toBe(429);
      const body = await lastRes?.json();
      expect(body.error).toContain("rate limit exceeded");
    });
  });

  // =========================================================================
  // TASK 12: Production Information Leakage Prevention
  // =========================================================================
  describe("Task 12: Information Leakage Prevention", () => {
    it("does not expose internal details in 500 error responses during production", async () => {
      (process.env as any).NODE_ENV = "production";

      // Send malformed body that triggers a parsing exception
      const req = new Request("http://localhost:3000/api/ai/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{ malformed json",
      });

      const res = await aiDetectHandler(req);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error).toBe("DetectionProcessingFailed");
      expect(body.details).toBeUndefined(); // Must NOT leak details in production!
    });
  });
});
