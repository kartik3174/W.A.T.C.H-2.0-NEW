import { DeviceService, isDemoMode } from "@/lib/device-service";
import { EventService } from "@/lib/event-service";
import { SensorService } from "@/lib/sensor-service";
import { AnalyticsService } from "@/lib/analytics-service";
import { LiveDashboardView } from "@/components/dashboard/LiveDashboardView";

export const revalidate = 0; // Dynamic server component

export default async function DashboardPage() {
  const isDemo = isDemoMode();
  const summary = await AnalyticsService.getSummary();
  const devices = await DeviceService.getAllDevices();
  const events = await EventService.getEvents({ limit: 10 });
  const sensorHistory = await SensorService.getHistory(24);
  const speciesData = await AnalyticsService.getSpeciesDistribution();
  const dailyData = await AnalyticsService.getDailyActivity(7);

  return (
    <LiveDashboardView
      initialSummary={summary}
      initialDevices={devices}
      initialEvents={events}
      initialSensorHistory={sensorHistory}
      initialSpeciesData={speciesData}
      initialDailyData={dailyData}
      isDemo={isDemo}
    />
  );
}
