"use client";

import {
  Camera,
  Radio,
  WifiOff,
  Flame,
  Binary,
  Bell,
  Thermometer,
} from "lucide-react";
import { DashboardSummary } from "@watch/shared-types";

interface StatsCardsProps {
  summary: DashboardSummary;
}

export function StatsCards({ summary }: StatsCardsProps) {
  const stats = [
    {
      title: "Registered Nodes",
      value: summary.totalDevices,
      subtext: `${summary.onlineDevices} Online / ${summary.offlineDevices} Offline`,
      icon: Camera,
      color: "text-emerald-400",
      border: "border-emerald-800/40",
      bg: "bg-emerald-950/20",
    },
    {
      title: "Online Nodes",
      value: summary.onlineDevices,
      subtext: "Active heartbeats within 90s",
      icon: Radio,
      color: "text-emerald-400",
      border: "border-emerald-800/40",
      bg: "bg-emerald-950/20",
    },
    {
      title: "Motion Triggers",
      value: summary.motionEventsCount,
      subtext: "HC-SR501 PIR events logged",
      icon: Flame,
      color: "text-amber-400",
      border: "border-amber-800/40",
      bg: "bg-amber-950/20",
    },
    {
      title: "Wildlife Detections",
      value: summary.wildlifeDetectionsCount,
      subtext: "AI verified species classifications",
      icon: Binary,
      color: "text-cyan-400",
      border: "border-cyan-800/40",
      bg: "bg-cyan-950/20",
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {stats.map((item) => {
        const Icon = item.icon;
        return (
          <div
            key={item.title}
            className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] relative overflow-hidden shadow-md flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#8ca896] tracking-tight">
                {item.title}
              </span>
              <div className={`p-1.5 rounded-lg border ${item.border} ${item.bg}`}>
                <Icon className={`w-4 h-4 ${item.color}`} />
              </div>
            </div>

            <div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight font-mono">
                {item.value}
              </div>
              <p className="text-[11px] text-[#5f7d6a] mt-1 font-medium">{item.subtext}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
