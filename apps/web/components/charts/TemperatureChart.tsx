"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface TemperatureChartProps {
  data: Array<{
    time: string;
    temperature: number | null;
  }>;
}

export function TemperatureChart({ data }: TemperatureChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-xs text-[#5f7d6a] border border-[#1b3223] rounded-xl bg-[#0f1d14]">
        No historical temperature telemetry available.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] p-4 shadow-lg">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-xs font-bold text-white tracking-tight">Ambient Temperature Trend</h3>
          <p className="text-[11px] text-[#6b8575]">Recorded by field DHT11 sensor (°C)</p>
        </div>
        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-mono">
          Last 24 Hours
        </span>
      </div>

      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="tempGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#162c1e" />
            <XAxis dataKey="time" stroke="#486854" fontSize={10} tickLine={false} />
            <YAxis stroke="#486854" fontSize={10} tickLine={false} domain={["auto", "auto"]} unit="°" />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0a130d",
                borderColor: "#1b3223",
                borderRadius: "8px",
                fontSize: "11px",
                color: "#fff",
              }}
              formatter={(value: any) => [`${value} °C`, "Temperature"]}
            />
            <Area
              type="monotone"
              dataKey="temperature"
              stroke="#10b981"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#tempGradient)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
