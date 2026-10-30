"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Camera,
  Wifi,
  Thermometer,
  Flame,
  Radio,
  Clock,
  Edit2,
  Check,
  X,
  ExternalLink,
} from "lucide-react";
import { DeviceInfo } from "@watch/shared-types";
import { ConnectionStatusBadge } from "./ConnectionStatusBadge";
import { formatTimeAgo, formatTimestamp } from "@/lib/utils";

interface DeviceCardProps {
  device: DeviceInfo;
  onDeviceUpdated?: () => void;
}

export function DeviceCard({ device, onDeviceUpdated }: DeviceCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [nameInput, setNameInput] = useState(device.deviceName);
  const [saving, setSaving] = useState(false);

  const handleSaveName = async () => {
    if (!nameInput.trim()) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/devices/${device.deviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: nameInput.trim() }),
      });
      if (res.ok) {
        setIsEditing(false);
        onDeviceUpdated?.();
      }
    } catch {
      alert("Failed to update device name.");
    } finally {
      setSaving(false);
    }
  };

  const getRssiQuality = (rssi?: number) => {
    if (rssi === undefined) return { label: "Unknown", color: "text-zinc-500" };
    if (rssi >= -65) return { label: "Excellent", color: "text-emerald-400" };
    if (rssi >= -75) return { label: "Good", color: "text-emerald-500" };
    if (rssi >= -85) return { label: "Fair", color: "text-amber-400" };
    return { label: "Weak", color: "text-rose-400" };
  };

  const rssiInfo = getRssiQuality(device.rssi);

  return (
    <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] hover:border-[#2b4c37] transition-all p-4 flex flex-col justify-between shadow-lg">
      <div>
        {/* Header & Status */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex-1">
            {isEditing ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="px-2 py-1 rounded bg-[#09110c] border border-emerald-600 text-xs text-white focus:outline-none w-full"
                  autoFocus
                />
                <button
                  onClick={handleSaveName}
                  disabled={saving}
                  className="p-1 rounded bg-emerald-600 text-black hover:bg-emerald-500"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setIsEditing(false)}
                  className="p-1 rounded bg-[#182b20] text-zinc-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 group">
                <h3 className="font-bold text-sm text-white group-hover:text-emerald-300 transition-colors">
                  {device.deviceName}
                </h3>
                <button
                  onClick={() => setIsEditing(true)}
                  className="opacity-0 group-hover:opacity-100 p-1 text-[#6b8575] hover:text-white transition-opacity"
                  title="Rename device"
                >
                  <Edit2 className="w-3 h-3" />
                </button>
              </div>
            )}
            <p className="text-[11px] font-mono text-[#5f7d6a] mt-0.5">{device.deviceId}</p>
          </div>
          <ConnectionStatusBadge status={device.status} />
        </div>

        {/* Model & Network Info */}
        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-[#0a130d] border border-[#15271c] mb-3 text-[11px]">
          <div>
            <span className="text-[#5f7d6a] block text-[10px] uppercase font-semibold">Model</span>
            <span className="text-[#9cb5a6] font-mono">{device.metadata.hardwareModel}</span>
          </div>
          <div>
            <span className="text-[#5f7d6a] block text-[10px] uppercase font-semibold">Camera Sensor</span>
            <span className="text-[#9cb5a6] font-mono">{device.metadata.cameraSensor}</span>
          </div>
          <div>
            <span className="text-[#5f7d6a] block text-[10px] uppercase font-semibold">Local IP</span>
            <span className="text-white font-mono">{device.ipAddress || "Not assigned"}</span>
          </div>
          <div>
            <span className="text-[#5f7d6a] block text-[10px] uppercase font-semibold">Wi-Fi RSSI</span>
            <span className={`font-mono ${rssiInfo.color}`}>
              {device.rssi ? `${device.rssi} dBm (${rssiInfo.label})` : "N/A"}
            </span>
          </div>
        </div>

        {/* Capabilities Chips */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          <span
            className={`px-2 py-0.5 rounded text-[10px] flex items-center gap-1 border ${
              device.capabilities.hasCamera
                ? "bg-emerald-950/60 text-emerald-300 border-emerald-800"
                : "bg-zinc-900 text-zinc-500 border-zinc-800"
            }`}
          >
            <Camera className="w-2.5 h-2.5" /> Camera
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[10px] flex items-center gap-1 border ${
              device.capabilities.hasPIR
                ? "bg-emerald-950/60 text-emerald-300 border-emerald-800"
                : "bg-zinc-900 text-zinc-500 border-zinc-800"
            }`}
          >
            <Flame className="w-2.5 h-2.5" /> PIR Motion
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[10px] flex items-center gap-1 border ${
              device.capabilities.hasDHT11
                ? "bg-emerald-950/60 text-emerald-300 border-emerald-800"
                : "bg-zinc-900 text-zinc-500 border-zinc-800"
            }`}
          >
            <Thermometer className="w-2.5 h-2.5" /> DHT11
          </span>
        </div>
      </div>

      {/* Footer & Actions */}
      <div className="pt-3 border-t border-[#1b3223] flex items-center justify-between text-xs">
        <span className="text-[11px] text-[#5f7d6a] flex items-center gap-1">
          <Clock className="w-3 h-3" />
          Last seen {formatTimeAgo(device.lastSeen)}
        </span>

        <div className="flex items-center gap-2">
          {device.status === "online" && (
            <Link
              href={`/monitoring?deviceId=${device.deviceId}`}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm shadow-emerald-700/20"
            >
              <Radio className="w-3 h-3" />
              Connect
            </Link>
          )}
          {device.status === "offline" && (
            <button
              onClick={() => alert(`Device ${device.deviceId} is offline. Verify power supply and Wi-Fi reachability.`)}
              className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-zinc-400 text-xs"
            >
              Diagnostics
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
