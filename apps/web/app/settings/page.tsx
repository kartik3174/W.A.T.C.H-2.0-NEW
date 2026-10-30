"use client";

import { useState } from "react";
import {
  Settings as SettingsIcon,
  ShieldCheck,
  Cpu,
  Binary,
  Bell,
  Thermometer,
  Droplets,
  Save,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { DEFAULT_THRESHOLDS } from "@watch/shared-types";

export default function SettingsPage() {
  const [thresholds, setThresholds] = useState(DEFAULT_THRESHOLDS);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleSaveThresholds = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="border-b border-[#1b3223] pb-4">
        <div className="flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-emerald-400" />
          <h1 className="text-xl font-extrabold text-white tracking-tight">
            Platform Settings & Thresholds
          </h1>
        </div>
        <p className="text-xs text-[#769381] mt-0.5">
          Configure sensor safety boundaries, AI inference pipeline parameters, and operating mode
        </p>
      </div>

      {/* Mode Configuration Card */}
      <div className="p-5 rounded-xl border border-[#1b3223] bg-[#0f1d14] space-y-3 shadow-lg">
        <h3 className="font-bold text-sm text-white flex items-center gap-2">
          <Cpu className="w-4 h-4 text-emerald-400" />
          Operating Mode & Hardware Integration
        </h3>
        <p className="text-xs text-[#769381] leading-relaxed">
          W.A.T.C.H supports dual operating modes. In <strong>Demo Mode</strong>, the dashboard displays high-fidelity simulated camera trap data, environmental telemetry, and YOLO classifications. In <strong>Live Hardware Mode</strong>, readings originate strictly from real connected ESP32-CAM nodes and DHT11 sensors.
        </p>
        <div className="p-3 rounded-lg bg-[#09110c] border border-[#15271c] flex items-center justify-between text-xs">
          <div>
            <span className="font-bold text-white block">Environment Mode Variable</span>
            <span className="text-[11px] text-[#5f7d6a] font-mono">
              NEXT_PUBLIC_WATCH_MODE = &quot;hardware&quot; | &quot;demo&quot;
            </span>
          </div>
          <span className="px-2.5 py-1 rounded bg-amber-950 text-amber-300 border border-amber-700 text-xs font-bold font-mono">
            ACTIVE: DEMO (SIMULATION)
          </span>
        </div>
      </div>

      {/* Sensor Safety Threshold Form */}
      <form
        onSubmit={handleSaveThresholds}
        className="p-5 rounded-xl border border-[#1b3223] bg-[#0f1d14] space-y-4 shadow-lg"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-400" />
            <h3 className="font-bold text-sm text-white">Sensor Alert Threshold Rules</h3>
          </div>
          {savedSuccess && (
            <span className="text-xs text-emerald-400 flex items-center gap-1 font-semibold animate-pulse">
              <CheckCircle2 className="w-3.5 h-3.5" /> Thresholds Saved
            </span>
          )}
        </div>

        <p className="text-xs text-[#769381]">
          Trigger automated in-app alerts when physical DHT11 sensor readings violate these boundaries:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              High Temperature Warning (&gt; °C)
            </label>
            <input
              type="number"
              step="0.5"
              value={thresholds.tempHigh}
              onChange={(e) => setThresholds({ ...thresholds, tempHigh: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Low / Freezing Temperature Alert (&le; °C)
            </label>
            <input
              type="number"
              step="0.5"
              value={thresholds.tempLow}
              onChange={(e) => setThresholds({ ...thresholds, tempLow: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              High Relative Humidity Warning (&gt; % RH)
            </label>
            <input
              type="number"
              step="1"
              value={thresholds.humidityHigh}
              onChange={(e) => setThresholds({ ...thresholds, humidityHigh: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Extreme Aridity / Wildfire Warning (&le; % RH)
            </label>
            <input
              type="number"
              step="1"
              value={thresholds.humidityLow}
              onChange={(e) => setThresholds({ ...thresholds, humidityLow: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-md shadow-emerald-700/30"
          >
            <Save className="w-3.5 h-3.5" /> Save Thresholds
          </button>
        </div>
      </form>

      {/* Services Health & Backend Connectivity */}
      <div className="p-5 rounded-xl border border-[#1b3223] bg-[#0f1d14] space-y-3 shadow-lg text-xs">
        <h3 className="font-bold text-sm text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          Backend Subsystems Health & Endpoints
        </h3>

        <div className="divide-y divide-[#15271c]">
          <div className="py-2.5 flex items-center justify-between">
            <div>
              <span className="font-semibold text-white">Next.js App Router API</span>
              <span className="block text-[11px] text-[#5f7d6a] font-mono">/api/health</span>
            </div>
            <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 font-mono text-[10px] border border-emerald-800">
              OPERATIONAL
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <span className="font-semibold text-white">Python Wildlife AI Microservice</span>
              <span className="block text-[11px] text-[#5f7d6a] font-mono">
                {process.env.AI_SERVICE_URL || "http://127.0.0.1:8000"}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded bg-cyan-950 text-cyan-400 font-mono text-[10px] border border-cyan-800">
              CONFIGURED (YOLOv8)
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <span className="font-semibold text-white">Persistence Layer</span>
              <span className="block text-[11px] text-[#5f7d6a] font-mono">
                Cloud Firestore & In-Memory Store
              </span>
            </div>
            <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 font-mono text-[10px] border border-emerald-800">
              READY
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
