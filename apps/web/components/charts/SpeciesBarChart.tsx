"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { SpeciesDistribution } from "@watch/shared-types";

interface SpeciesBarChartProps {
  data: SpeciesDistribution[];
}

const COLORS = ["#10b981", "#06b6d4", "#f59e0b", "#8b5cf6", "#ec4899", "#3b82f6"];

export function SpeciesBarChart({ data }: SpeciesBarChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-xs text-[#5f7d6a] border border-[#1b3223] rounded-xl bg-[#0f1d14]">
        No wildlife classification records found in current dataset.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] p-4 shadow-lg">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-xs font-bold text-white tracking-tight">Identified Wildlife Distribution</h3>
          <p className="text-[11px] text-[#6b8575]">Species counts classified via AI service</p>
        </div>
        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-mono">
          YOLO Inference
        </span>
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#162c1e" horizontal={false} />
            <XAxis type="number" stroke="#486854" fontSize={10} tickLine={false} />
            <YAxis
              type="category"
              dataKey="species"
              stroke="#8ca896"
              fontSize={11}
              tickLine={false}
              width={90}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0a130d",
                borderColor: "#1b3223",
                borderRadius: "8px",
                fontSize: "11px",
                color: "#fff",
              }}
              formatter={(val: any, name: any, item: any) => [
                `${val} sightings (Avg Conf: ${(item.payload.avgConfidence * 100).toFixed(0)}%)`,
                "Count",
              ]}
            />
            <Bar dataKey="count" radius={[0, 4, 4, 0]}>
              {data.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
