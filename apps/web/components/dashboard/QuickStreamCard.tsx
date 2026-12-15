"use client";

import Link from "next/link";
import { useState } from "react";
import { Radio, Play, ExternalLink, Camera, ArrowRight } from "lucide-react";
import { DeviceInfo } from "@watch/shared-types";

interface QuickStreamCardProps {
  device?: DeviceInfo | null;
}

export function QuickStreamCard({ device }: QuickStreamCardProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [streamSrc, setStreamSrc] = useState<string | null>(null);
  const [isFallback, setIsFallback] = useState(false);

  if (!device) {
    return (
      <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] p-6 text-center shadow-lg">
        <Camera className="w-8 h-8 text-[#2f4a38] mx-auto mb-2" />
        <h4 className="text-xs font-semibold text-white mb-1">No Active Camera Stream</h4>
        <p className="text-[11px] text-[#6b8575] mb-4">
          Register or power on an ESP32-CAM to view live video feeds.
        </p>
        <Link
          href="/devices"
          className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-emerald-400 text-xs inline-flex items-center gap-1.5"
        >
          Add Device
        </Link>
      </div>
    );
  }

  const initialStreamUrl = device.ipAddress
    ? `/api/camera/stream?ip=${encodeURIComponent(device.ipAddress)}&port=81`
    : device.streamUrl || null;

  const handleStartPlay = () => {
    setIsFallback(false);
    setStreamSrc(initialStreamUrl);
    setIsPlaying(true);
  };

  const handleStreamError = () => {
    if (!isFallback && device.ipAddress) {
      setIsFallback(true);
      setStreamSrc(`/api/camera/snapshot?ip=${encodeURIComponent(device.ipAddress)}&t=${Date.now()}`);
    } else {
      setIsPlaying(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] overflow-hidden shadow-lg flex flex-col justify-between">
      <div className="p-3.5 border-b border-[#1b3223] flex items-center justify-between bg-[#0c1710]">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <h4 className="text-xs font-bold text-white tracking-tight">{device.deviceName}</h4>
          {isFallback && (
            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-700/60 font-bold uppercase">
              SNAPSHOT
            </span>
          )}
        </div>
        <Link
          href={`/monitoring?deviceId=${device.deviceId}`}
          className="text-[11px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium"
        >
          Full Feed <ArrowRight className="w-3 h-3" />
        </Link>
      </div>

      <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
        {isPlaying && streamSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={streamSrc}
            alt="Quick Camera Feed"
            className="w-full h-full object-contain select-none"
            onError={handleStreamError}
          />
        ) : (
          <div className="text-center p-4">
            <button
              onClick={handleStartPlay}
              className="w-12 h-12 rounded-full bg-emerald-600/90 hover:bg-emerald-500 text-black flex items-center justify-center mx-auto mb-2 transition-transform hover:scale-105 shadow-lg shadow-emerald-700/40"
            >
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </button>
            <p className="text-[11px] text-[#769381]">Click to open live camera preview</p>
          </div>
        )}
      </div>

      <div className="p-2.5 bg-[#0a130d] border-t border-[#1b3223] flex items-center justify-between text-[11px] text-[#5f7d6a] font-mono">
        <span>IP: {device.ipAddress || "LAN"}</span>
        <span>Sensor: {device.metadata.cameraSensor}</span>
      </div>
    </div>
  );
}
