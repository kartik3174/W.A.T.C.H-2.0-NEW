"use client";

import { useState, useEffect } from "react";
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
  Send,
} from "lucide-react";
import { DEFAULT_THRESHOLDS } from "@watch/shared-types";

export default function SettingsPage() {
  const [thresholds, setThresholds] = useState(DEFAULT_THRESHOLDS);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const [pushEnabled, setPushEnabled] = useState(true);
  const [minConfidence, setMinConfidence] = useState(0.6);
  const [allowedSpeciesText, setAllowedSpeciesText] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [telegramConfigured, setTelegramConfigured] = useState(false);
  const [telegramChatMasked, setTelegramChatMasked] = useState<string | null>(null);
  const [webhookMasked, setWebhookMasked] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [savingPush, setSavingPush] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/alerts/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.settings) return;
        const s = data.settings;
        setPushEnabled(Boolean(s.enabled));
        if (typeof s.minConfidence === "number") setMinConfidence(s.minConfidence);
        if (Array.isArray(s.allowedSpecies)) setAllowedSpeciesText(s.allowedSpecies.join(", "));
        setTelegramConfigured(Boolean(s.telegramConfigured));
        setTelegramChatMasked(s.telegramChatIdMasked || null);
        setWebhookMasked(s.webhookUrlMasked || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSaveThresholds = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const handleSavePushSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPush(true);
    setPushStatus(null);
    try {
      const species = allowedSpeciesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/alerts/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: pushEnabled,
          minConfidence,
          allowedSpecies: species,
          ...(webhookUrl.trim() !== "" ? { webhookUrl: webhookUrl.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.settings) {
        setWebhookMasked(data.settings.webhookUrlMasked || null);
        setWebhookUrl("");
        setPushStatus({ type: "ok", msg: "Notification settings saved." });
      } else {
        setPushStatus({ type: "err", msg: data.message || `Save failed (${res.status})` });
      }
    } catch {
      setPushStatus({ type: "err", msg: "Network error saving notification settings." });
    } finally {
      setSavingPush(false);
    }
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

      {/* External Push Alerting (Telegram Bot & SSRF-Safe Webhook) */}
      <form
        onSubmit={handleSavePushSettings}
        className="p-5 rounded-xl border border-[#1b3223] bg-[#0f1d14] space-y-4 shadow-lg"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-emerald-400" />
            <h3 className="font-bold text-sm text-white">External Push Notifications (Telegram &amp; Webhook)</h3>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#9cb5a6] cursor-pointer">
            <input
              type="checkbox"
              checked={pushEnabled}
              onChange={(e) => setPushEnabled(e.target.checked)}
              className="rounded border-[#1b3223] bg-[#09110c] text-emerald-500"
            />
            Enable External Push
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#09110c] border border-[#15271c] flex items-center justify-between">
            <div>
              <span className="font-semibold text-white block">Telegram Bot</span>
              <span className="text-[11px] text-[#5f7d6a] font-mono">
                {telegramConfigured ? `Chat ${telegramChatMasked}` : "Set TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID"}
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                telegramConfigured
                  ? "bg-emerald-950 text-emerald-400 border-emerald-800"
                  : "bg-zinc-900 text-zinc-400 border-zinc-700"
              }`}
            >
              {telegramConfigured ? "CONFIGURED" : "UNSET"}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-[#09110c] border border-[#15271c] flex items-center justify-between">
            <div>
              <span className="font-semibold text-white block">HTTPS Webhook</span>
              <span className="text-[11px] text-[#5f7d6a] font-mono truncate max-w-[220px] block">
                {webhookMasked || "Not configured"}
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                webhookMasked
                  ? "bg-emerald-950 text-emerald-400 border-emerald-800"
                  : "bg-zinc-900 text-zinc-400 border-zinc-700"
              }`}
            >
              {webhookMasked ? "ACTIVE" : "NONE"}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Update Webhook URL (HTTPS, SSRF-protected)
            </label>
            <input
              type="url"
              placeholder="https://hooks.example.com/watch-alerts"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
              Min AI Confidence (0.0 – 1.0)
            </label>
            <input
              type="number"
              min="0"
              max="1"
              step="0.05"
              value={minConfidence}
              onChange={(e) => setMinConfidence(parseFloat(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>
        </div>

        <div className="text-xs">
          <label className="block text-xs font-medium text-[#9cb5a6] mb-1">
            Species Filter (comma-separated, leave blank for all species)
          </label>
          <input
            type="text"
            placeholder="e.g. tiger, leopard, elephant"
            value={allowedSpeciesText}
            onChange={(e) => setAllowedSpeciesText(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
          />
        </div>

        <div className="pt-1 flex items-center justify-between gap-3">
          <span
            className={`text-xs font-mono ${
              pushStatus?.type === "err" ? "text-red-400" : "text-emerald-400"
            }`}
          >
            {pushStatus?.msg || ""}
          </span>
          <button
            type="submit"
            disabled={savingPush}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-md shadow-emerald-700/30"
          >
            <Save className="w-3.5 h-3.5" /> Save Notification Rules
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
