"use client";

import { AlertTriangle, Cpu, ArrowRight } from "lucide-react";
import Link from "next/link";

interface DemoBannerProps {
  isDemo: boolean;
  onToggleMode?: () => void;
}

export function DemoBanner({ isDemo, onToggleMode }: DemoBannerProps) {
  if (!isDemo) {
    return (
      <div className="bg-emerald-950/40 border-b border-emerald-500/20 px-4 py-2 text-xs flex items-center justify-between">
        <div className="flex items-center gap-2 text-emerald-300">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="font-semibold uppercase tracking-wider">Live Hardware Mode</span>
          <span className="text-emerald-500/80">• Telemetry reflects authentic ESP32-CAM and DHT11 readings</span>
        </div>
        <Link
          href="/devices"
          className="text-emerald-400 hover:text-emerald-200 underline font-medium flex items-center gap-1"
        >
          View Registered Nodes <ArrowRight className="w-3 h-3" />
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-amber-950/30 border-b border-amber-600/30 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-amber-300 font-medium">
        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-900/60 border border-amber-600/40 text-[11px] font-bold text-amber-200 uppercase tracking-wider">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          Demo Mode Active
        </div>
        <span className="text-[#c7a982]">
          Displaying simulated camera trap data & environmental telemetry. Connect physical ESP32-CAM hardware to switch to live mode.
        </span>
      </div>
      <div className="flex items-center gap-3">
        <Link
          href="/devices"
          className="px-2.5 py-1 rounded bg-[#16271c] hover:bg-[#1f3727] text-emerald-300 border border-emerald-700/50 text-[11px] font-medium flex items-center gap-1.5 transition-colors"
        >
          <Cpu className="w-3 h-3 text-emerald-400" />
          Register ESP32-CAM
        </Link>
      </div>
    </div>
  );
}
