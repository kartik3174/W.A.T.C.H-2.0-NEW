import { SensorService } from "@/lib/sensor-service";
import { SensorGauge } from "@/components/sensors/SensorGauge";
import { TemperatureChart } from "@/components/charts/TemperatureChart";
import { HumidityChart } from "@/components/charts/HumidityChart";
import { Thermometer, Droplets, Clock, ShieldCheck, AlertTriangle } from "lucide-react";
import Link from "next/link";

export const revalidate = 0;

export default async function EnvironmentPage() {
  const latest = await SensorService.getLatestReading();
  const history = await SensorService.getHistory(24);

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
            <Thermometer className="w-5 h-5 text-emerald-400" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Temperature & Relative Humidity
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Microclimate monitoring via field DHT11 / DHT22 environmental sensors
          </p>
        </div>

        <Link
          href="/environment/history"
          className="px-3 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
        >
          <Clock className="w-3.5 h-3.5" />
          Full Telemetry Logs
        </Link>
      </div>

      {/* Primary Real-Time Gauge */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold text-white uppercase tracking-wider">
          Active Field Readings
        </h2>
        <SensorGauge
          temperature={latest?.temperature ?? null}
          humidity={latest?.humidity ?? null}
          isValid={latest?.isValid ?? false}
          lastReadingTime={latest ? new Date(latest.timestamp).toLocaleTimeString() : undefined}
          errorMessage={latest?.errorMessage}
        />
      </div>

      {/* Threshold Policies Information */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] text-xs space-y-2">
          <div className="flex items-center gap-2 font-bold text-white">
            <Thermometer className="w-4 h-4 text-emerald-400" />
            <span>Temperature Safety Boundaries</span>
          </div>
          <p className="text-[11px] text-[#769381] leading-relaxed">
            Automatic threshold checks protect equipment and warn of habitat freezing or wildfire heat waves:
          </p>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono pt-1">
            <div className="p-2 rounded bg-[#09110c] border border-[#15271c]">
              <span className="text-[#6b8575] block text-[10px]">High Temp Threshold</span>
              <span className="text-amber-400 font-bold">&gt; 35.0 °C</span>
            </div>
            <div className="p-2 rounded bg-[#09110c] border border-[#15271c]">
              <span className="text-[#6b8575] block text-[10px]">Freezing Threshold</span>
              <span className="text-cyan-400 font-bold">&le; 0.0 °C</span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] text-xs space-y-2">
          <div className="flex items-center gap-2 font-bold text-white">
            <Droplets className="w-4 h-4 text-cyan-400" />
            <span>Relative Humidity Boundaries</span>
          </div>
          <p className="text-[11px] text-[#769381] leading-relaxed">
            Monitors humidity for optical condensation on OV2640 lenses and environmental drought levels:
          </p>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono pt-1">
            <div className="p-2 rounded bg-[#09110c] border border-[#15271c]">
              <span className="text-[#6b8575] block text-[10px]">High Condensation</span>
              <span className="text-cyan-400 font-bold">&gt; 85.0 % RH</span>
            </div>
            <div className="p-2 rounded bg-[#09110c] border border-[#15271c]">
              <span className="text-[#6b8575] block text-[10px]">Aridity / Fire Risk</span>
              <span className="text-amber-400 font-bold">&le; 20.0 % RH</span>
            </div>
          </div>
        </div>
      </div>

      {/* Historical Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <TemperatureChart data={tempChartData} />
        <HumidityChart data={humChartData} />
      </div>
    </div>
  );
}
