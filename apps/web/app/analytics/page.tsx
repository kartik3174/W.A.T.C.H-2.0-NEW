import { AnalyticsService } from "@/lib/analytics-service";
import { DailyEventsChart } from "@/components/charts/DailyEventsChart";
import { SpeciesBarChart } from "@/components/charts/SpeciesBarChart";
import { TemperatureChart } from "@/components/charts/TemperatureChart";
import { HumidityChart } from "@/components/charts/HumidityChart";
import { SensorService } from "@/lib/sensor-service";
import { BarChart3, Clock, Cpu, Info, CheckCircle2, Download } from "lucide-react";
import { formatShortTime, formatTimestamp } from "@/lib/utils";

export const revalidate = 0;

export default async function AnalyticsPage() {
  const summary = await AnalyticsService.getSummary();
  const species = await AnalyticsService.getSpeciesDistribution();
  const daily = await AnalyticsService.getDailyActivity(7);
  const uptimes = await AnalyticsService.getDeviceUptimeStats();
  const sensorHistory = await SensorService.getHistory(24);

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
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-emerald-400" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Wildlife Event Analytics & Field Metrics
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Aggregated telemetry, motion frequency trends, and AI classification metrics
          </p>
        </div>

        <a
          href="/api/analytics/export"
          download="watch-telemetry.csv"
          className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm shadow-emerald-700/30"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </a>
      </div>

      {/* Primary Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <DailyEventsChart data={daily} />
        <SpeciesBarChart data={species} />
        <TemperatureChart data={tempChartData} />
        <HumidityChart data={humChartData} />
      </div>

      {/* Device Uptime & Reliability Table */}
      <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] overflow-hidden shadow-lg">
        <div className="p-4 border-b border-[#1b3223] bg-[#0c1710] flex items-center justify-between">
          <div>
            <h3 className="font-bold text-xs text-white">Device Reliability & Heartbeat Health</h3>
            <p className="text-[11px] text-[#6b8575]">
              Estimated uptime and availability based on periodic 30-second ping signals
            </p>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-mono">
            Heartbeat Watchdog
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#09110c] text-[#5f7d6a] font-mono uppercase text-[10px] border-b border-[#1b3223]">
              <tr>
                <th className="py-2.5 px-4">Device Node</th>
                <th className="py-2.5 px-4">Hardware Identifier</th>
                <th className="py-2.5 px-4">Current Status</th>
                <th className="py-2.5 px-4">Availability Estimate</th>
                <th className="py-2.5 px-4">Last Ping Received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#15271c] font-mono text-xs">
              {uptimes.map((d) => (
                <tr key={d.deviceId} className="hover:bg-[#13251a] transition-colors">
                  <td className="py-2.5 px-4 text-white font-sans font-semibold">
                    {d.deviceName}
                  </td>
                  <td className="py-2.5 px-4 text-[#9cb5a6]">{d.deviceId}</td>
                  <td className="py-2.5 px-4">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                        d.status === "online"
                          ? "bg-emerald-950 text-emerald-400 border-emerald-800"
                          : "bg-zinc-900 text-zinc-500 border-zinc-800"
                      }`}
                    >
                      {d.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-bold text-emerald-400">
                    {d.availabilityPercent}%
                  </td>
                  <td className="py-2.5 px-4 text-[#769381]" suppressHydrationWarning>
                    {formatTimestamp(d.lastHeartbeat)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
