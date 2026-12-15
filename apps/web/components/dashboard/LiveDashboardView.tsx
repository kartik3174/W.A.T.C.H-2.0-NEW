"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  DashboardSummary,
  DeviceInfo,
  MotionEvent,
  SensorHistoryPoint,
  SpeciesDistribution,
  DailyEventCount,
} from "@watch/shared-types";
import { StatsCards } from "@/components/dashboard/StatsCards";
import { QuickStreamCard } from "@/components/dashboard/QuickStreamCard";
import { RecentEventsFeed } from "@/components/dashboard/RecentEventsFeed";
import { UsbConnectionPanel } from "@/components/dashboard/UsbConnectionPanel";
import { SensorGauge } from "@/components/sensors/SensorGauge";
import { TemperatureChart } from "@/components/charts/TemperatureChart";
import { HumidityChart } from "@/components/charts/HumidityChart";
import { SpeciesBarChart } from "@/components/charts/SpeciesBarChart";
import { DailyEventsChart } from "@/components/charts/DailyEventsChart";
import { Radio, Plus, ArrowRight, Activity, Wifi } from "lucide-react";
import { formatTimeOnly, formatShortTime } from "@/lib/utils";

interface LiveDashboardViewProps {
  initialSummary: DashboardSummary;
  initialDevices: DeviceInfo[];
  initialEvents: MotionEvent[];
  initialSensorHistory: SensorHistoryPoint[];
  initialSpeciesData: SpeciesDistribution[];
  initialDailyData: DailyEventCount[];
  isDemo: boolean;
}

export function LiveDashboardView({
  initialSummary,
  initialDevices,
  initialEvents,
  initialSensorHistory,
  initialSpeciesData,
  initialDailyData,
  isDemo,
}: LiveDashboardViewProps) {
  const [summary, setSummary] = useState<DashboardSummary>(initialSummary);
  const [devices, setDevices] = useState<DeviceInfo[]>(initialDevices);
  const [events, setEvents] = useState<MotionEvent[]>(initialEvents);
  const [sensorHistory, setSensorHistory] = useState<SensorHistoryPoint[]>(initialSensorHistory);
  const [isLiveActive, setIsLiveActive] = useState<boolean>(true);
  const [lastSyncTime, setLastSyncTime] = useState<string>("Just now");

  const primaryOnlineDevice = devices.find((d) => d.status === "online") || devices[0];

  // Live polling for sensors, history, and stats
  useEffect(() => {
    let isMounted = true;

    const pollLiveTelemetry = async () => {
      try {
        const res = await fetch("/api/sensors/latest", {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });

        if (!res.ok) return;

        const data = await res.json();

        if (isMounted) {
          setIsLiveActive(true);
          setLastSyncTime(formatTimeOnly(new Date()));

          // Update sensor history for charts
          if (Array.isArray(data.history) && data.history.length > 0) {
            setSensorHistory(data.history);
          }

          // Update summary stats
          if (data.summary) {
            setSummary((prev) => ({
              ...prev,
              ...data.summary,
              currentTemperature: data.reading?.temperature ?? prev.currentTemperature,
              currentHumidity: data.reading?.humidity ?? prev.currentHumidity,
              sensorAvailable: data.reading?.isValid ?? prev.sensorAvailable,
            }));
          }
        }
      } catch {
        if (isMounted) setIsLiveActive(false);
      }
    };

    // Poll latest sensor telemetry every 2.5 seconds
    const telemetryInterval = setInterval(pollLiveTelemetry, 2500);

    // Poll latest events every 8 seconds
    const pollEvents = async () => {
      try {
        const res = await fetch("/api/events?limit=10", {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          const evtData = await res.json();
          if (isMounted && Array.isArray(evtData.events)) {
            setEvents(evtData.events);
          }
        }
      } catch {
        // Retain current events
      }
    };
    const eventsInterval = setInterval(pollEvents, 8000);

    return () => {
      isMounted = false;
      clearInterval(telemetryInterval);
      clearInterval(eventsInterval);
    };
  }, []);

  // Format sensor data for charts
  const tempChartData = sensorHistory.map((s) => ({
    time: formatShortTime(s.timestamp),
    temperature: s.temperature,
  }));

  const humChartData = sensorHistory.map((s) => ({
    time: formatShortTime(s.timestamp),
    humidity: s.humidity,
  }));

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Wildlife Conservation Dashboard
            </h1>
            {isDemo ? (
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700/60 font-bold uppercase tracking-wider font-mono">
                DEMO MODE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950/90 text-emerald-400 border border-emerald-500/40 font-mono shadow-sm shadow-emerald-500/20">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                LIVE SYNC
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

      {/* USB Direct Serial Bridge (COM4) Status & Controls */}
      <UsbConnectionPanel deviceId={primaryOnlineDevice?.deviceId || "WATCH-CAM-001"} />

      {/* 6-7. Environmental Gauges (Temperature & Relative Humidity) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold text-white uppercase tracking-wider">
              Current Environmental Conditions
            </h2>
            <span className="text-[10px] text-[#52715e] font-mono">
              Auto-synced
            </span>
          </div>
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
          lastReadingTime={sensorHistory[0] ? formatTimeOnly(sensorHistory[0].timestamp) : undefined}
          autoRefresh={false}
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
          <SpeciesBarChart data={initialSpeciesData} />
          <DailyEventsChart data={initialDailyData} />
        </div>
      </div>
    </div>
  );
}

