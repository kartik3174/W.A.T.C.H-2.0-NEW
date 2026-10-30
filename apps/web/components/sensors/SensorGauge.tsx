"use client";

import { Thermometer, Droplets, AlertCircle } from "lucide-react";

interface SensorGaugeProps {
  temperature: number | null;
  humidity: number | null;
  isValid: boolean;
  lastReadingTime?: string;
  errorMessage?: string;
}

export function SensorGauge({
  temperature,
  humidity,
  isValid,
  lastReadingTime,
  errorMessage,
}: SensorGaugeProps) {
  const getTempComfort = (temp: number | null) => {
    if (temp === null) return { text: "No Data", color: "text-zinc-500", bg: "bg-zinc-800" };
    if (temp < 0) return { text: "Freezing", color: "text-blue-400", bg: "bg-blue-950" };
    if (temp < 15) return { text: "Cool", color: "text-cyan-400", bg: "bg-cyan-950" };
    if (temp <= 28) return { text: "Optimal", color: "text-emerald-400", bg: "bg-emerald-950" };
    if (temp <= 35) return { text: "Warm", color: "text-amber-400", bg: "bg-amber-950" };
    return { text: "Extreme Heat", color: "text-rose-400", bg: "bg-rose-950" };
  };

  const getHumidityComfort = (hum: number | null) => {
    if (hum === null) return { text: "No Data", color: "text-zinc-500", bg: "bg-zinc-800" };
    if (hum < 25) return { text: "Very Dry", color: "text-amber-400", bg: "bg-amber-950" };
    if (hum <= 65) return { text: "Ideal", color: "text-emerald-400", bg: "bg-emerald-950" };
    if (hum <= 85) return { text: "Humid", color: "text-cyan-400", bg: "bg-cyan-950" };
    return { text: "Extreme Condensation", color: "text-blue-400", bg: "bg-blue-950" };
  };

  const tempStatus = getTempComfort(temperature);
  const humStatus = getHumidityComfort(humidity);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {/* Temperature Card */}
      <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] relative overflow-hidden shadow-lg">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#9cb5a6]">
            <Thermometer className="w-4 h-4 text-emerald-400" />
            <span>Ambient Temperature</span>
          </div>
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-emerald-800/40 ${tempStatus.color} ${tempStatus.bg}`}
          >
            {tempStatus.text}
          </span>
        </div>

        <div className="flex items-baseline gap-2 mb-2">
          {isValid && temperature !== null ? (
            <>
              <span className="text-3xl font-extrabold text-white tracking-tight font-mono">
                {temperature.toFixed(1)}
              </span>
              <span className="text-sm font-semibold text-emerald-400">°C</span>
            </>
          ) : (
            <div className="flex items-center gap-2 text-zinc-500 text-sm font-medium py-1">
              <AlertCircle className="w-4 h-4 text-amber-500" />
              <span>Sensor Unavailable</span>
            </div>
          )}
        </div>

        <div className="text-[11px] text-[#5f7d6a] flex items-center justify-between">
          <span>Sensor: DHT11 (GPIO 14)</span>
          {lastReadingTime && <span>Updated: {lastReadingTime}</span>}
        </div>
      </div>

      {/* Relative Humidity Card */}
      <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] relative overflow-hidden shadow-lg">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#9cb5a6]">
            <Droplets className="w-4 h-4 text-cyan-400" />
            <span>Relative Humidity</span>
          </div>
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-cyan-800/40 ${humStatus.color} ${humStatus.bg}`}
          >
            {humStatus.text}
          </span>
        </div>

        <div className="flex items-baseline gap-2 mb-2">
          {isValid && humidity !== null ? (
            <>
              <span className="text-3xl font-extrabold text-white tracking-tight font-mono">
                {humidity.toFixed(1)}
              </span>
              <span className="text-sm font-semibold text-cyan-400">% RH</span>
            </>
          ) : (
            <div className="flex items-center gap-2 text-zinc-500 text-sm font-medium py-1">
              <AlertCircle className="w-4 h-4 text-amber-500" />
              <span>Sensor Unavailable</span>
            </div>
          )}
        </div>

        <div className="text-[11px] text-[#5f7d6a] flex items-center justify-between">
          <span>Target Range: 40% - 70%</span>
          {errorMessage && <span className="text-rose-400 truncate max-w-[150px]">{errorMessage}</span>}
        </div>
      </div>
    </div>
  );
}
