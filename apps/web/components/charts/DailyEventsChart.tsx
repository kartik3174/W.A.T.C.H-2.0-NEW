"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { DailyEventCount } from "@watch/shared-types";

interface DailyEventsChartProps {
  data: DailyEventCount[];
}

export function DailyEventsChart({ data }: DailyEventsChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-xs text-[#5f7d6a] border border-[#1b3223] rounded-xl bg-[#0f1d14]">
        No daily motion event records available.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] p-4 shadow-lg">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-xs font-bold text-white tracking-tight">Daily Motion & Wildlife Activity</h3>
          <p className="text-[11px] text-[#6b8575]">PIR trigger count vs confirmed wildlife detections</p>
        </div>
        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-mono">
          7-Day Activity
        </span>
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#162c1e" />
            <XAxis dataKey="date" stroke="#486854" fontSize={10} tickLine={false} />
            <YAxis stroke="#486854" fontSize={10} tickLine={false} />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0a130d",
                borderColor: "#1b3223",
                borderRadius: "8px",
                fontSize: "11px",
                color: "#fff",
              }}
            />
            <Legend
              wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }}
              formatter={(value) => (value === "events" ? "PIR Triggers" : "Wildlife Confirmed")}
            />
            <Bar dataKey="events" fill="#f59e0b" radius={[4, 4, 0, 0]} name="events" />
            <Bar dataKey="wildlifeDetections" fill="#10b981" radius={[4, 4, 0, 0]} name="wildlifeDetections" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
