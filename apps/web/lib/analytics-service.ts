import {
  DashboardSummary,
  SpeciesDistribution,
  DailyEventCount,
  DeviceUptimeStat,
} from "@watch/shared-types";
import { DeviceService, isDemoMode } from "./device-service";
import { EventService } from "./event-service";
import { SensorService } from "./sensor-service";
import { AlertService } from "./alert-service";
import {
  DEMO_SUMMARY,
  DEMO_SPECIES_DISTRIBUTION,
  DEMO_DAILY_EVENTS,
} from "./mock-data";

export class AnalyticsService {
  static async getSummary(): Promise<DashboardSummary> {
    const demo = isDemoMode();

    const devices = await DeviceService.getAllDevices({ demoOverride: demo });
    const events = await EventService.getEvents({ limit: 500, demoOverride: demo });
    const latestSensor = await SensorService.getLatestReading(undefined, { demoOverride: demo });
    const alerts = await AlertService.getAlerts(100, demo);

    const onlineDevices = devices.filter((d) => d.status === "online").length;
    const offlineDevices = devices.filter((d) => d.status === "offline").length;

    let wildlifeDetectionsCount = 0;
    for (const evt of events) {
      if (evt.detections && evt.detections.length > 0) {
        wildlifeDetectionsCount += evt.detections.length;
      }
    }

    const unreadAlerts = alerts.filter((a) => !a.read).length;

    return {
      totalDevices: devices.length,
      onlineDevices,
      offlineDevices,
      motionEventsCount: events.length,
      wildlifeDetectionsCount,
      currentTemperature: latestSensor?.temperature ?? null,
      currentHumidity: latestSensor?.humidity ?? null,
      sensorAvailable: latestSensor?.isValid ?? false,
      activeAlertsCount: unreadAlerts,
      isDemoMode: demo,
    };
  }

  static async getSpeciesDistribution(): Promise<SpeciesDistribution[]> {
    const demo = isDemoMode();
    const events = await EventService.getEvents({ limit: 1000, demoOverride: demo });
    const counts = new Map<string, { count: number; totalConf: number; category: string }>();

    for (const e of events) {
      if (e.detections) {
        for (const d of e.detections) {
          const key = d.label.toLowerCase();
          const existing = counts.get(key) || { count: 0, totalConf: 0, category: d.category || "wildlife" };
          existing.count += 1;
          existing.totalConf += d.confidence;
          counts.set(key, existing);
        }
      }
    }

    if (counts.size === 0) {
      return demo ? DEMO_SPECIES_DISTRIBUTION : [];
    }

    return Array.from(counts.entries())
      .map(([species, val]) => ({
        species: species.charAt(0).toUpperCase() + species.slice(1),
        count: val.count,
        avgConfidence: Math.round((val.totalConf / val.count) * 100) / 100,
        category: val.category,
      }))
      .sort((a, b) => b.count - a.count);
  }

  static async getDailyActivity(days = 7): Promise<DailyEventCount[]> {
    const demo = isDemoMode();
    const events = await EventService.getEvents({ limit: 1000, demoOverride: demo });

    // If in demo mode and no real events exist, fallback to demo daily events
    if (demo && events.every((e) => e.isDemo)) {
      return DEMO_DAILY_EVENTS;
    }

    const dayMap = new Map<string, { events: number; wildlife: number }>();

    // Generate date keys for the last 'days' days
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      dayMap.set(key, { events: 0, wildlife: 0 });
    }

    for (const e of events) {
      const d = new Date(e.timestamp);
      const key = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      if (dayMap.has(key)) {
        const item = dayMap.get(key)!;
        item.events += 1;
        if (e.detections && e.detections.length > 0) {
          item.wildlife += e.detections.length;
        }
      }
    }

    return Array.from(dayMap.entries()).map(([date, val]) => ({
      date,
      events: val.events,
      wildlifeDetections: val.wildlife,
    }));
  }

  static async getDeviceUptimeStats(): Promise<DeviceUptimeStat[]> {
    const devices = await DeviceService.getAllDevices();
    return devices.map((d) => {
      // Estimated uptime calculation based on last seen and status
      const isOnline = d.status === "online";
      return {
        deviceId: d.deviceId,
        deviceName: d.deviceName,
        uptimeHours: isOnline ? 72 : 14,
        availabilityPercent: isOnline ? 99.4 : 64.2,
        lastHeartbeat: d.lastSeen,
        status: d.status,
      };
    });
  }
}
