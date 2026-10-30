import { describe, it, expect, beforeEach } from "vitest";
import { GET as probeHandler } from "../app/api/devices/probe/route";
import { createSessionToken } from "../lib/auth-service";
import { resetRateLimits } from "../lib/rate-limiter";

describe("Device Probe SSRF Defense", () => {
  beforeEach(() => {
    resetRateLimits();
  });
  const adminToken = createSessionToken({
    uid: "usr-admin-001",
    email: "admin@watch.conservation",
    displayName: "Admin",
    role: "administrator",
  });
  const viewerToken = createSessionToken({
    uid: "usr-viewer-001",
    email: "viewer@watch.conservation",
    displayName: "Viewer",
    role: "viewer",
  });

  const authHeaders = {
    Cookie: `watch_session=${adminToken}`,
  };

  it("blocks unauthenticated probe requests with 401", async () => {
    const req = new Request("http://localhost:3000/api/devices/probe?ip=192.168.1.100");
    const res = await probeHandler(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("blocks unauthorized viewer probe requests with 403", async () => {
    const req = new Request("http://localhost:3000/api/devices/probe?ip=192.168.1.100", {
      headers: { Cookie: `watch_session=${viewerToken}` },
    });
    const res = await probeHandler(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Forbidden");
  });

  it("rejects missing ip query parameter with 400", async () => {
    const req = new Request("http://localhost:3000/api/devices/probe", {
      headers: authHeaders,
    });
    const res = await probeHandler(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Query parameter 'ip' is required");
  });

  it("blocks arbitrary hostnames and URLs", async () => {
    const badTargets = [
      "evil.com",
      "http://attacker.site",
      "google.com",
      "localhost",
      "internal.service.local",
    ];

    for (const target of badTargets) {
      const req = new Request(`http://localhost:3000/api/devices/probe?ip=${encodeURIComponent(target)}`, {
        headers: authHeaders,
      });
      const res = await probeHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("ForbiddenTarget");
      expect(body.message).toContain("valid numeric IPv4 address");
    }
  });

  it("blocks loopback addresses (127.0.0.0/8) to prevent attacking localhost services", async () => {
    const loopbacks = ["127.0.0.1", "127.0.0.1:8000", "127.0.1.5", "127.255.255.254"];

    for (const ip of loopbacks) {
      const req = new Request(`http://localhost:3000/api/devices/probe?ip=${encodeURIComponent(ip)}`, {
        headers: authHeaders,
      });
      const res = await probeHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("ForbiddenTarget");
      expect(body.message).toContain("loopback");
    }
  });

  it("blocks cloud instance metadata service (169.254.169.254 / link-local) to prevent credential theft", async () => {
    const metadataIps = [
      "169.254.169.254", // AWS, GCP, Azure, DigitalOcean IMDS
      "169.254.169.254:80",
      "169.254.1.1",
    ];

    for (const ip of metadataIps) {
      const req = new Request(`http://localhost:3000/api/devices/probe?ip=${encodeURIComponent(ip)}`, {
        headers: authHeaders,
      });
      const res = await probeHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("ForbiddenTarget");
      expect(body.message).toContain("cloud metadata");
    }
  });

  it("blocks zero network (0.0.0.0) and multicast/broadcast spaces", async () => {
    const dangerous = ["0.0.0.0", "224.0.0.1", "255.255.255.255"];

    for (const ip of dangerous) {
      const req = new Request(`http://localhost:3000/api/devices/probe?ip=${encodeURIComponent(ip)}`, {
        headers: authHeaders,
      });
      const res = await probeHandler(req);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("ForbiddenTarget");
    }
  });
});
