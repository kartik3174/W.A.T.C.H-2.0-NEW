import { SensorService } from "@/lib/sensor-service";
import { TemperatureChart } from "@/components/charts/TemperatureChart";
import { HumidityChart } from "@/components/charts/HumidityChart";
import { History, Thermometer, Droplets, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { formatTimestamp } from "@/lib/utils";

export const revalidate = 0;

export default async function EnvironmentalHistoryPage() {
  const history = await SensorService.getHistory(50);

  const tempChartData = history.map((s) => ({
    time: new Date(s.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    temperature: s.temperature,
  }));

  const humChartData = history.map((s) => ({
    time: new Date(s.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    humidity: s.humidity,
  }));

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Link
              href="/environment"
              className="p-1 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-400"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Environmental Telemetry History
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Granular time-series log of temperature and humidity readings
          </p>
        </div>
      </div>

      {/* Visual Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <TemperatureChart data={tempChartData} />
        <HumidityChart data={humChartData} />
      </div>

      {/* Historical Data Table */}
      <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] overflow-hidden shadow-lg">
        <div className="p-3.5 border-b border-[#1b3223] bg-[#0c1710] flex items-center justify-between">
          <h3 className="font-bold text-xs text-white">Chronological Sensor Records</h3>
          <span className="text-[10px] text-[#5f7d6a] font-mono">{history.length} data points</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#09110c] text-[#5f7d6a] font-mono uppercase text-[10px] border-b border-[#1b3223]">
              <tr>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Device Node</th>
                <th className="py-2.5 px-4">Temperature</th>
                <th className="py-2.5 px-4">Relative Humidity</th>
                <th className="py-2.5 px-4">Quality Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#15271c] font-mono text-xs">
              {history.map((record, idx) => (
                <tr key={idx} className="hover:bg-[#13251a] transition-colors">
                  <td className="py-2.5 px-4 text-[#9cb5a6]">
                    {formatTimestamp(record.timestamp)}
                  </td>
                  <td className="py-2.5 px-4 text-white">
                    {record.deviceId || "WATCH-CAM-001"}
                  </td>
                  <td className="py-2.5 px-4 font-bold text-emerald-400">
                    {record.temperature !== null ? `${record.temperature} °C` : "N/A"}
                  </td>
                  <td className="py-2.5 px-4 font-bold text-cyan-400">
                    {record.humidity !== null ? `${record.humidity} % RH` : "N/A"}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 text-[10px] font-bold border border-emerald-800">
                      VALID
                    </span>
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
