"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { Radio, RefreshCw, Cpu, ExternalLink } from "lucide-react";
import { NotificationDropdown } from "./NotificationDropdown";
import { DeviceInfo } from "@watch/shared-types";

interface TopNavProps {
  isDemo: boolean;
}

export function TopNav({ isDemo }: TopNavProps) {
  const [activeDevice, setActiveDevice] = useState<DeviceInfo | null>(null);

  useEffect(() => {
    const fetchActiveDevice = async () => {
      try {
        const res = await fetch("/api/devices");
        if (res.ok) {
          const data = await res.json();
          if (data.devices && data.devices.length > 0) {
            setActiveDevice(data.devices[0]);
          }
        }
      } catch {
        // Fallback
      }
    };

    fetchActiveDevice();
    const interval = setInterval(fetchActiveDevice, 20000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="h-14 border-b border-[#1b3223] bg-[#0c1710] px-6 flex items-center justify-between sticky top-0 z-40">
      {/* Active Device / Connection Bar */}
      <div className="flex items-center gap-4">
        {activeDevice ? (
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#111f16] border border-[#1b3223] text-xs">
            <span
              className={`w-2 h-2 rounded-full ${
                activeDevice.status === "online"
                  ? "bg-emerald-400 animate-pulse shadow-sm shadow-emerald-400"
                  : "bg-zinc-500"
              }`}
            />
            <span className="font-medium text-white">{activeDevice.deviceName}</span>
            <span className="text-[#5f7d6a] font-mono text-[11px]">
              {activeDevice.ipAddress ? `[${activeDevice.ipAddress}]` : `[${activeDevice.deviceId}]`}
            </span>
            <span
              className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded ${
                activeDevice.status === "online"
                  ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                  : "bg-zinc-800 text-zinc-400"
              }`}
            >
              {activeDevice.status}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-[#6b8575]">
            <Radio className="w-3.5 h-3.5 text-[#3e5e49]" />
            <span>No IoT Device Selected</span>
          </div>
        )}
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-3">
        {/* Live Stream Quick Action */}
        <Link
          href="/monitoring"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs transition-colors shadow-sm shadow-emerald-600/30"
        >
          <Radio className="w-3.5 h-3.5 animate-pulse" />
          <span>Live Feed</span>
        </Link>

        {/* Device Registration Shortcut */}
        <Link
          href="/devices"
          className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-xs font-medium text-emerald-300 transition-colors"
        >
          <Cpu className="w-3.5 h-3.5 text-emerald-400" />
          <span>Device Hub</span>
        </Link>

        {/* Notifications */}
        <NotificationDropdown />

        {/* Status Profile Chip */}
        <div className="h-8 w-8 rounded-full bg-emerald-950 border border-emerald-500/40 flex items-center justify-center text-xs font-bold text-emerald-400">
          WH
        </div>
      </div>
    </header>
  );
}
