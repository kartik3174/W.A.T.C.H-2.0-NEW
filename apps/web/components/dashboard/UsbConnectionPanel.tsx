"use client";

import { useEffect, useState, useCallback } from "react";
import { Usb, Wifi, Camera, RefreshCw, Volume2, VolumeX, Radio, AlertTriangle } from "lucide-react";
import { formatTimeOnly } from "@/lib/utils";

interface UsbStatusResponse {
  deviceId: string;
  comPort: string;
  baudRate: number;
  bridgeConnected: boolean;
  esp32Verified: boolean;
  transportMode: "USB" | "Wi-Fi Fallback" | "Disconnected";
  firmwareVersion: string | null;
  cameraSensor: string | null;
  lastHeartbeatAt: string | null;
  lastSensorAt: string | null;
  lastEsp32FrameAt: string | null;
  receivedImages: number;
  serialErrors: number;
  lastError: string | null;
  pendingCommandCount: number;
  deviceOnline: boolean;
  wifiConnected: boolean;
  ipAddress: string | null;
}

export function UsbConnectionPanel({ deviceId = "WATCH-CAM-001" }: { deviceId?: string }) {
  const [status, setStatus] = useState<UsbStatusResponse | null>(null);
  const [busyCmd, setBusyCmd] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/usb/status?deviceId=${encodeURIComponent(deviceId)}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        const data: UsbStatusResponse = await res.json();
        setStatus(data);
      }
    } catch {
      // Keep last known state
    }
  }, [deviceId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (active) await fetchStatus();
    };
    load();
    const timer = setInterval(load, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [fetchStatus]);

  const sendCommand = async (
    cmd: "CAPTURE_SNAPSHOT" | "STATUS" | "PING" | "BUZZER_ON" | "BUZZER_OFF" | "SET_MODE",
    mode?: "USB" | "WIFI" | "HYBRID"
  ) => {
    setBusyCmd(cmd + (mode || ""));
    setFeedback(null);
    try {
      const res = await fetch("/api/usb/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId, cmd, ...(mode ? { mode } : {}) }),
      });
      if (res.ok) {
        setFeedback(`Queued ${cmd}${mode ? ` (${mode})` : ""} for ${deviceId}`);
        await fetchStatus();
      } else {
        const err = await res.json().catch(() => ({}));
        setFeedback(err.message || `Command rejected (${res.status})`);
      }
    } catch {
      setFeedback("Failed to queue command");
    } finally {
      setBusyCmd(null);
    }
  };

  const [usbStreamActive, setUsbStreamActive] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);

  useEffect(() => {
    if (!usbStreamActive) return;
    const t = setInterval(() => {
      setPreviewTick((n) => n + 1);
    }, 350);
    return () => clearInterval(t);
  }, [usbStreamActive]);

  const toggleUsbStream = async () => {
    const nextAction = usbStreamActive ? "stop" : "start";
    setBusyCmd("USB_STREAM");
    try {
      const res = await fetch("/api/usb/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId, action: nextAction }),
      });
      if (res.ok) {
        setUsbStreamActive(nextAction === "start");
        setFeedback(`USB live preview ${nextAction === "start" ? "started (60s auto-timeout)" : "stopped"}`);
      }
    } catch {
      setFeedback("Failed to toggle USB live preview");
    } finally {
      setBusyCmd(null);
    }
  };

  const transport = status?.transportMode || "Disconnected";
  const isUsbActive = transport === "USB" && Boolean(status?.esp32Verified);
  const isWifiFallback = transport === "Wi-Fi Fallback";

  return (
    <div className="rounded-xl bg-[#0d1811] border border-[#1b3223] p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1b3223] pb-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`p-2 rounded-lg border ${
              isUsbActive
                ? "bg-emerald-950/80 border-emerald-500/40 text-emerald-400"
                : isWifiFallback
                ? "bg-sky-950/80 border-sky-500/40 text-sky-400"
                : "bg-[#111f16] border-[#1b3223] text-[#769381]"
            }`}
          >
            {isWifiFallback ? <Wifi className="w-4 h-4" /> : <Usb className="w-4 h-4" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                USB Device Connection ({status?.comPort || "COM4"})
              </h3>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-semibold border ${
                  isUsbActive
                    ? "bg-emerald-950/90 text-emerald-400 border-emerald-500/40"
                    : isWifiFallback
                    ? "bg-sky-950/90 text-sky-300 border-sky-500/40"
                    : status?.bridgeConnected
                    ? "bg-amber-950/80 text-amber-300 border-amber-600/40"
                    : "bg-zinc-900 text-zinc-400 border-zinc-700"
                }`}
              >
                {isUsbActive
                  ? "USB VERIFIED"
                  : isWifiFallback
                  ? "WI-FI FALLBACK"
                  : status?.bridgeConnected
                  ? "WAITING ESP32"
                  : "DISCONNECTED"}
              </span>
            </div>
            <p className="text-[11px] text-[#769381] mt-0.5 font-mono">
              Node: {deviceId} • Sensor: {status?.cameraSensor || "OV3660"} • Baud: {status?.baudRate || 115200}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleUsbStream}
            disabled={busyCmd !== null}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors border ${
              usbStreamActive
                ? "bg-rose-950/80 hover:bg-rose-900 text-rose-200 border-rose-600/50"
                : "bg-[#111f16] hover:bg-[#182d20] text-emerald-300 border-[#1b3223]"
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {usbStreamActive ? "Stop USB Preview" : "USB Live Preview"}
          </button>
          <button
            type="button"
            onClick={() => sendCommand("CAPTURE_SNAPSHOT")}
            disabled={busyCmd !== null}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-black text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
            USB Snapshot
          </button>
          <button
            type="button"
            onClick={() => sendCommand("PING")}
            disabled={busyCmd !== null}
            className="px-2.5 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-300 text-xs font-medium flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync
          </button>
          <button
            type="button"
            onClick={() => sendCommand("SET_MODE", "USB")}
            disabled={busyCmd !== null}
            className="px-2 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-xs text-[#b7d3c1] font-mono"
            title="Prefer direct USB serial without requiring Wi-Fi"
          >
            USB Mode
          </button>
          <button
            type="button"
            onClick={() => sendCommand("SET_MODE", "HYBRID")}
            disabled={busyCmd !== null}
            className="px-2 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-xs text-[#b7d3c1] font-mono"
            title="Prefer USB when connected with automatic Wi-Fi fallback"
          >
            Hybrid
          </button>
          <button
            type="button"
            onClick={() => sendCommand("SET_MODE", "WIFI")}
            disabled={busyCmd !== null}
            className="px-2 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-xs text-[#b7d3c1] font-mono"
            title="Switch device communication to Wi-Fi fallback"
          >
            Wi-Fi Mode
          </button>
          <button
            type="button"
            onClick={() => sendCommand("BUZZER_ON")}
            disabled={busyCmd !== null}
            className="p-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-amber-300"
            title="Test Buzzer ON"
          >
            <Volume2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => sendCommand("BUZZER_OFF")}
            disabled={busyCmd !== null}
            className="p-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-[#769381]"
            title="Silence Buzzer"
          >
            <VolumeX className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 text-xs">
        <div className="bg-[#111f16]/70 rounded-lg px-3 py-2 border border-[#1b3223]">
          <div className="text-[10px] text-[#769381] uppercase">Transport Mode</div>
          <div className="font-mono font-semibold text-white mt-0.5 flex items-center gap-1.5">
            <Radio className="w-3 h-3 text-emerald-400" />
            {transport}
          </div>
        </div>
        <div className="bg-[#111f16]/70 rounded-lg px-3 py-2 border border-[#1b3223]">
          <div className="text-[10px] text-[#769381] uppercase">Last USB Heartbeat</div>
          <div className="font-mono font-semibold text-white mt-0.5" suppressHydrationWarning>
            {status?.lastHeartbeatAt ? formatTimeOnly(status.lastHeartbeatAt) : "—"}
          </div>
        </div>
        <div className="bg-[#111f16]/70 rounded-lg px-3 py-2 border border-[#1b3223]">
          <div className="text-[10px] text-[#769381] uppercase">USB Snapshots</div>
          <div className="font-mono font-semibold text-emerald-300 mt-0.5">
            {status?.receivedImages ?? 0}
          </div>
        </div>
        <div className="bg-[#111f16]/70 rounded-lg px-3 py-2 border border-[#1b3223]">
          <div className="text-[10px] text-[#769381] uppercase">Serial Errors</div>
          <div className="font-mono font-semibold text-white mt-0.5">
            {status?.serialErrors ?? 0}
          </div>
        </div>
      </div>

      {(status?.lastError || feedback) && (
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-mono px-2.5 py-1.5 rounded bg-[#111f16] border border-[#1b3223] text-[#a7c6b2]">
          <span className="flex items-center gap-1.5 truncate">
            {status?.lastError && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
            {feedback || status?.lastError}
          </span>
        </div>
      )}

      {usbStreamActive && (
        <div className="mt-3 rounded-lg overflow-hidden border border-[#1b3223] bg-[#080f0b] p-2">
          <div className="text-[10px] font-mono text-emerald-400 mb-1.5">
            USB LIVE PREVIEW (/api/usb/frame/{deviceId})
          </div>
          <img
            src={`/api/usb/frame/${encodeURIComponent(deviceId)}?t=${previewTick}`}
            alt={`USB Live Preview ${deviceId}`}
            className="w-full max-h-64 object-contain rounded bg-black"
          />
        </div>
      )}
    </div>
  );
}

