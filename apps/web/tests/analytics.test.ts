import { describe, it, expect, beforeEach } from "vitest";
import { AnalyticsService } from "../lib/analytics-service";

describe("Analytics Calculation & Empty Dataset Handling", () => {
  beforeEach(() => {
    process.env.WATCH_MODE = "hardware";
  });

  it("should gracefully handle empty dataset without throwing errors", async () => {
    const summary = await AnalyticsService.getSummary();
    expect(summary).toBeDefined();
    expect(summary.totalDevices).toBeGreaterThanOrEqual(0);
    expect(summary.isDemoMode).toBe(false);

    const species = await AnalyticsService.getSpeciesDistribution();
    expect(Array.isArray(species)).toBe(true);

    const activity = await AnalyticsService.getDailyActivity(7);
    expect(activity).toHaveLength(7);
    activity.forEach((day) => {
      expect(day.events).toBeGreaterThanOrEqual(0);
      expect(day.wildlifeDetections).toBeGreaterThanOrEqual(0);
    });

    const uptimes = await AnalyticsService.getDeviceUptimeStats();
    expect(Array.isArray(uptimes)).toBe(true);
  });
});
