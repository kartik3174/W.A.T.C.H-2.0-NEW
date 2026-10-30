import { describe, it, expect } from "vitest";
import { POST } from "../app/api/ai/detect/route";

describe("AI Camera Detection Method (/api/ai/detect)", () => {
  it("detects Woman passing through camera with human category", async () => {
    const req = new Request("http://localhost:3000/api/ai/detect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "WATCH-CAM-001",
        simulatePassage: "woman",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.totalDetections).toBeGreaterThan(0);
    expect(data.detections[0].label).toBe("Woman");
    expect(data.detections[0].category).toBe("human");
    expect(data.detections[0].confidence).toBeGreaterThan(0.9);
    expect(data.announcement).toContain("Woman detected");
  });

  it("detects Man passing through camera with human category", async () => {
    const req = new Request("http://localhost:3000/api/ai/detect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "WATCH-CAM-001",
        simulatePassage: "man",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.totalDetections).toBeGreaterThan(0);
    expect(data.detections[0].label).toBe("Man");
    expect(data.detections[0].category).toBe("human");
    expect(data.detections[0].confidence).toBeGreaterThan(0.9);
    expect(data.announcement).toContain("Man detected");
  });

  it("detects diverse animal species correctly (Tiger, Elephant, Deer, Bear)", async () => {
    const animals = ["Bengal Tiger", "Asian Elephant", "Spotted Deer", "Black Bear"];

    for (const animal of animals) {
      const req = new Request("http://localhost:3000/api/ai/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: "WATCH-CAM-001",
          simulatePassage: animal,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.totalDetections).toBeGreaterThan(0);
      expect(data.detections[0].label).toBe(animal);
      expect(data.detections[0].category).toBe("wildlife");
      expect(data.detections[0].confidence).toBeGreaterThan(0.85);
      expect(data.announcement).toContain(animal);
    }
  });

  it("correctly generates normalized bounding boxes for overlay rendering", async () => {
    const req = new Request("http://localhost:3000/api/ai/detect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "WATCH-CAM-001",
        simulatePassage: "woman",
      }),
    });

    const res = await POST(req);
    const data = await res.json();
    const box = data.detections[0].box;

    expect(box).toBeDefined();
    expect(box.x1).toBeGreaterThanOrEqual(0);
    expect(box.y1).toBeGreaterThanOrEqual(0);
    expect(box.x2).toBeLessThanOrEqual(1);
    expect(box.y2).toBeLessThanOrEqual(1);
    expect(box.x2).toBeGreaterThan(box.x1);
    expect(box.y2).toBeGreaterThan(box.y1);
  });

  it("labels simulated passage with isDemo: true and isSimulation: true", async () => {
    const req = new Request("http://localhost:3000/api/ai/detect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "WATCH-CAM-001",
        simulatePassage: "Bengal Tiger",
      }),
    });

    const res = await POST(req);
    const data = await res.json();
    expect(data.isDemo).toBe(true);
    expect(data.isSimulation).toBe(true);
  });

  it("strictly rejects simulated passage with 403 when in hardware mode", async () => {
    const prevEnv = process.env.WATCH_MODE;
    process.env.WATCH_MODE = "hardware";
    try {
      const req = new Request("http://localhost:3000/api/ai/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: "WATCH-CAM-001",
          simulatePassage: "Asian Elephant",
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("disabled in hardware mode");
    } finally {
      process.env.WATCH_MODE = prevEnv;
    }
  });

  it("returns 400 when neither frame nor simulatePassage is provided", async () => {
    const req = new Request("http://localhost:3000/api/ai/detect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "WATCH-CAM-001",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Missing image frame");
  });
});
