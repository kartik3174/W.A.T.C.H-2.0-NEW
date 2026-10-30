"use client";

import { useState } from "react";
import {
  X,
  Download,
  Thermometer,
  Droplets,
  Clock,
  Camera,
  Cpu,
  Flame,
  Binary,
  Layers,
} from "lucide-react";
import { MotionEvent } from "@watch/shared-types";
import { formatTimestamp } from "@/lib/utils";

interface EventDetailModalProps {
  event: MotionEvent | null;
  onClose: () => void;
}

export function EventDetailModal({ event, onClose }: EventDetailModalProps) {
  const [showBoxes, setShowBoxes] = useState(true);

  if (!event) return null;

  const handleDownload = () => {
    if (!event.imageUrl) return;
    const a = document.createElement("a");
    a.href = event.imageUrl;
    a.download = `${event.eventId}.jpg`;
    a.target = "_blank";
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[90vh] rounded-2xl bg-[#0f1d14] border border-[#1b3223] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-[#1b3223] flex items-center justify-between bg-[#0a140d]">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-950 border border-emerald-800 text-emerald-400">
              <Flame className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">{event.eventId}</h3>
              <p className="text-[11px] text-[#6b8575] font-mono">Device: {event.deviceName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowBoxes(!showBoxes)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors ${
                showBoxes
                  ? "bg-emerald-950 border-emerald-700 text-emerald-300"
                  : "bg-[#14261b] border-[#1b3223] text-zinc-400"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {showBoxes ? "Hide Bounding Boxes" : "Show Bounding Boxes"}
            </button>

            {event.imageUrl && (
              <button
                onClick={handleDownload}
                className="p-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-emerald-400 hover:text-white"
                title="Download Snapshot"
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Main Visual Image Area */}
          <div className="lg:col-span-2 relative aspect-[4/3] bg-black rounded-xl overflow-hidden border border-[#1b3223] flex items-center justify-center">
            {event.imageUrl ? (
              <div className="relative w-full h-full flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={event.imageUrl}
                  alt={event.eventId}
                  className="w-full h-full object-contain"
                />

                {/* AI Bounding Box Overlays */}
                {showBoxes &&
                  event.detections?.map((d, idx) => {
                    if (!d.box) return null;
                    const left = `${d.box.x1 * 100}%`;
                    const top = `${d.box.y1 * 100}%`;
                    const width = `${(d.box.x2 - d.box.x1) * 100}%`;
                    const height = `${(d.box.y2 - d.box.y1) * 100}%`;

                    return (
                      <div
                        key={idx}
                        className="absolute border-2 border-emerald-400 bg-emerald-500/10 pointer-events-none"
                        style={{ left, top, width, height }}
                      >
                        <span className="absolute -top-6 left-0 px-2 py-0.5 rounded bg-emerald-500 text-black text-[10px] font-bold uppercase tracking-wider font-mono shadow-md">
                          {d.label} {(d.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                    );
                  })}
              </div>
            ) : (
              <div className="text-center p-6 text-xs text-[#5f7d6a]">
                <Camera className="w-10 h-10 text-[#253f2e] mx-auto mb-2" />
                Snapshot stored on physical SD card or image not uploaded.
              </div>
            )}
          </div>

          {/* Metadata & Telemetry Sidebar */}
          <div className="space-y-4">
            {/* Environmental Readings at Capture */}
            <div className="p-4 rounded-xl bg-[#09110c] border border-[#1b3223]">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-3">
                Telemetry at Capture
              </h4>
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575] flex items-center gap-1.5">
                    <Thermometer className="w-3.5 h-3.5 text-emerald-400" /> Temperature:
                  </span>
                  <span className="text-white font-mono font-bold">
                    {event.temperatureAtCapture !== null ? `${event.temperatureAtCapture}°C` : "N/A"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575] flex items-center gap-1.5">
                    <Droplets className="w-3.5 h-3.5 text-cyan-400" /> Humidity:
                  </span>
                  <span className="text-white font-mono font-bold">
                    {event.humidityAtCapture !== null ? `${event.humidityAtCapture}%` : "N/A"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-400" /> Timestamp:
                  </span>
                  <span className="text-white font-mono text-[11px]">
                    {formatTimestamp(event.timestamp)}
                  </span>
                </div>
              </div>
            </div>

            {/* AI Classification Insights */}
            <div className="p-4 rounded-xl bg-[#09110c] border border-[#1b3223]">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-3 flex items-center justify-between">
                <span>AI Species Detection</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-400 border border-cyan-800 font-mono">
                  {event.aiStatus}
                </span>
              </h4>

              {event.detections && event.detections.length > 0 ? (
                <div className="space-y-2">
                  {event.detections.map((det, i) => (
                    <div
                      key={i}
                      className="p-2.5 rounded-lg bg-[#111f16] border border-emerald-900/60 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold text-emerald-300 capitalize text-xs">
                          {det.label}
                        </span>
                        <span className="block text-[10px] text-[#5f7d6a] capitalize">
                          Category: {det.category || "wildlife"}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-mono font-bold text-white">
                          {(det.confidence * 100).toFixed(1)}%
                        </span>
                        <span className="block text-[9px] text-[#6b8575]">Confidence</span>
                      </div>
                    </div>
                  ))}
                  {event.inferenceTimeMs && (
                    <p className="text-[10px] text-[#5f7d6a] font-mono pt-1">
                      Model: {event.aiModel || "yolov8"} ({event.inferenceTimeMs}ms)
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#5f7d6a]">
                  No wildlife detected in frame (thermal motion trigger only).
                </p>
              )}
            </div>

            {/* Device Details */}
            <div className="p-4 rounded-xl bg-[#09110c] border border-[#1b3223] text-xs space-y-1.5">
              <span className="text-[10px] font-bold text-[#6b8575] uppercase tracking-wider block mb-2">
                Hardware Node
              </span>
              <p className="text-white font-semibold">{event.deviceName}</p>
              <p className="text-[11px] text-[#5f7d6a] font-mono">ID: {event.deviceId}</p>
              <p className="text-[11px] text-[#5f7d6a]">
                Resolution: {event.imageResolution || "VGA 640x480"}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
