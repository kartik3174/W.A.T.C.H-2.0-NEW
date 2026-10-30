import Link from "next/link";
import { DeviceService, isDemoMode } from "@/lib/device-service";
import { EventService } from "@/lib/event-service";
import { SensorService } from "@/lib/sensor-service";
import { AnalyticsService } from "@/lib/analytics-service";
import { StatsCards } from "@/components/dashboard/StatsCards";
import { QuickStreamCard } from "@/components/dashboard/QuickStreamCard";
import { RecentEventsFeed } from "@/components/dashboard/RecentEventsFeed";
import { SensorGauge } from "@/components/sensors/SensorGauge";
import { TemperatureChart } from "@/components/charts/TemperatureChart";
import { HumidityChart } from "@/components/charts/HumidityChart";
import { SpeciesBarChart } from "@/components/charts/SpeciesBarChart";
import { DailyEventsChart } from "@/components/charts/DailyEventsChart";
import { Radio, Plus, AlertCircle, ArrowRight } from "lucide-react";

export const revalidate = 0; // Dynamic server component

export default async function DashboardPage() {
  const isDemo = isDemoMode();
  const summary = await AnalyticsService.getSummary();
  const devices = await DeviceService.getAllDevices();
  const events = await EventService.getEvents({ limit: 10 });
  const sensorHistory = await SensorService.getHistory(24);
  const speciesData = await AnalyticsService.getSpeciesDistribution();
  const dailyData = await AnalyticsService.getDailyActivity(7);

  const primaryOnlineDevice = devices.find((d) => d.status === "online") || devices[0];

  // Format sensor data for charts
  const tempChartData = sensorHistory.map((s) => ({
    time: new Date(s.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    temperature: s.temperature,
  }));

  const humChartData = sensorHistory.map((s) => ({
    time: new Date(s.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    humidity: s.humidity,
  }));

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Wildlife Conservation Dashboard
            </h1>
            {isDemo && (
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700/60 font-bold uppercase tracking-wider font-mono">
                DEMO MODE
              </span>
            )}
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Real-time telemetry, thermal motion events, and AI species classification
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/monitoring"
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm shadow-emerald-700/30"
          >
            <Radio className="w-3.5 h-3.5" />
            Live Camera Feed
          </Link>
          <Link
            href="/devices"
            className="px-3 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-300 text-xs font-medium flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Camera Node
          </Link>
        </div>
      </div>

      {/* 1-5. Core Stats Overview */}
      <StatsCards summary={summary} />

      {/* 6-7. Environmental Gauges (Temperature & Relative Humidity) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold text-white uppercase tracking-wider">
            Current Environmental Conditions
          </h2>
          <Link
            href="/environment"
            className="text-[11px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium"
          >
            Full Telemetry <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
        <SensorGauge
          temperature={summary.currentTemperature}
          humidity={summary.currentHumidity}
          isValid={summary.sensorAvailable}
          lastReadingTime={sensorHistory[0] ? new Date(sensorHistory[0].timestamp).toLocaleTimeString() : undefined}
        />
      </div>

      {/* 8-10, 14. Camera Preview & Recent Captures Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 space-y-2">
          <h2 className="text-xs font-bold text-white uppercase tracking-wider">
            Quick Camera Stream
          </h2>
          <QuickStreamCard device={primaryOnlineDevice} />
        </div>

        <div className="lg:col-span-2 space-y-2">
          <h2 className="text-xs font-bold text-white uppercase tracking-wider">
            Latest Motion Events & AI Detections
          </h2>
          <RecentEventsFeed events={events} />
        </div>
      </div>

      {/* 11-13. Historical Trends & Wildlife Charts */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold text-white uppercase tracking-wider">
          Telemetry Analytics & Activity History
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <TemperatureChart data={tempChartData} />
          <HumidityChart data={humChartData} />
          <SpeciesBarChart data={speciesData} />
          <DailyEventsChart data={dailyData} />
        </div>
      </div>
    </div>
  );
}
