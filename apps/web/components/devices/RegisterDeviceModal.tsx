"use client";

import { useState } from "react";
import { Plus, X, Cpu, CheckCircle } from "lucide-react";
import { DeviceInfo } from "@watch/shared-types";

interface RegisterDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRegistered?: () => void;
  onDeviceRegistered?: (device: DeviceInfo) => void;
}

export function RegisterDeviceModal({
  isOpen,
  onClose,
  onRegistered,
  onDeviceRegistered,
}: RegisterDeviceModalProps) {
  const [deviceId, setDeviceId] = useState("WATCH-CAM-");
  const [deviceName, setDeviceName] = useState("");
  const [ipAddress, setIpAddress] = useState("");
  const [deviceToken, setDeviceToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/devices/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Token": deviceToken.trim(),
        },
        body: JSON.stringify({
          deviceId: deviceId.trim(),
          deviceName: deviceName.trim() || deviceId.trim(),
          ipAddress: ipAddress.trim() || undefined,
          firmwareVersion: "1.0.0",
          capabilities: {
            hasCamera: true,
            hasPIR: true,
            hasDHT11: true,
            supportsMjpegStream: true,
          },
          metadata: {
            hardwareModel: "AI-Thinker ESP32-CAM",
            cameraSensor: "OV2640",
          },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.device) {
          onDeviceRegistered?.(data.device);
        }
        onRegistered?.();
        onClose();
      } else {
        const errData = await res.json();
        setError(errData.error || "Registration failed");
      }
    } catch {
      setError("Network error connecting to registration API");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#0f1d14] border border-[#1b3223] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-[#1b3223] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-950 border border-emerald-800 text-emerald-400">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">Register ESP32-CAM Node</h3>
              <p className="text-[11px] text-[#6b8575]">Add hardware device to local registry</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-[#6b8575] hover:text-white hover:bg-[#15271c]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Device Identifier (ID) <span className="text-emerald-400">*</span>
            </label>
            <input
              type="text"
              required
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              placeholder="e.g. WATCH-CAM-004"
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 font-mono"
            />
            <p className="text-[10px] text-[#5f7d6a] mt-1">
              Must match the DEVICE_ID configured in firmware.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Friendly Display Name
            </label>
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="e.g. South Ridge Pine Station"
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Local IP Address (Optional)
            </label>
            <input
              type="text"
              value={ipAddress}
              onChange={(e) => setIpAddress(e.target.value)}
              placeholder="e.g. 192.168.1.150"
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 font-mono"
            />
            <p className="text-[10px] text-[#5f7d6a] mt-1">
              Assigned by local Wi-Fi router via DHCP or static IP config.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Device Authentication Token <span className="text-emerald-400">*</span>
            </label>
            <input
              type="password"
              required
              value={deviceToken}
              onChange={(e) => setDeviceToken(e.target.value)}
              placeholder="API_DEVICE_TOKEN from config.h"
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 font-mono"
            />
            <p className="text-[10px] text-[#5f7d6a] mt-1">
              Secret token shared with ESP32 firmware (API_DEVICE_TOKEN).
            </p>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#14261b] hover:bg-[#1a3324] text-xs text-[#9cb5a6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-md shadow-emerald-700/30"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              {loading ? "Registering..." : "Register Node"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
