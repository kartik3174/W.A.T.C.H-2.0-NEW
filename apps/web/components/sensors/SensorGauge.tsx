"use client";

import { useState, useEffect, useRef } from "react";
import { Thermometer, Droplets, AlertCircle, RefreshCw } from "lucide-react";
import { DHT11Reading } from "@watch/shared-types";
import { formatTimeOnly } from "@/lib/utils";

interface SensorGaugeProps {
  temperature: number | null;
  humidity: number | null;
  isValid: boolean;
  lastReadingTime?: string;
  errorMessage?: string;
  deviceId?: string;
  autoRefresh?: boolean;
  refreshIntervalMs?: number;
  onReadingUpdate?: (reading: DHT11Reading) => void;
}

export function SensorGauge({
  temperature: initialTemp,
  humidity: initialHum,
  isValid: initialValid,
  lastReadingTime: initialTime,
  errorMessage: initialError,
  deviceId,
  autoRefresh = true,
  refreshIntervalMs = 2500,
  onReadingUpdate,
}: SensorGaugeProps) {
  const [temperature, setTemperature] = useState<number | null>(initialTemp);
  const [humidity, setHumidity] = useState<number | null>(initialHum);
  const [isValid, setIsValid] = useState<boolean>(initialValid);
  const [lastReadingTime, setLastReadingTime] = useState<string | undefined>(initialTime);
  const [errorMessage, setErrorMessage] = useState<string | undefined>(initialError);
  const [isLive, setIsLive] = useState<boolean>(autoRefresh);
  const [tempChanged, setTempChanged] = useState<boolean>(false);
  const [humChanged, setHumChanged] = useState<boolean>(false);

  const prevTempRef = useRef<number | null>(initialTemp);
  const prevHumRef = useRef<number | null>(initialHum);

  // Sync state if props change from SSR or parent
  useEffect(() => {
    setTemperature(initialTemp);
    setHumidity(initialHum);
    setIsValid(initialValid);
    setLastReadingTime(initialTime);
    setErrorMessage(initialError);
  }, [initialTemp, initialHum, initialValid, initialTime, initialError]);

  // Live auto-refresh polling
  useEffect(() => {
    if (!autoRefresh) return;

    let isMounted = true;

    const fetchLatestTelemetry = async () => {
      try {
        const query = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : "";
        const res = await fetch(`/api/sensors/latest${query}`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });

        if (!res.ok) return;

        const data = await res.json();
        const reading: DHT11Reading | undefined = data.reading;

        if (isMounted && reading) {
          const newTemp = reading.temperature ?? null;
          const newHum = reading.humidity ?? null;
          const newValid = Boolean(reading.isValid);

          // Detect delta and trigger brief visual pulse
          if (prevTempRef.current !== null && newTemp !== null && prevTempRef.current !== newTemp) {
            setTempChanged(true);
            setTimeout(() => {
              if (isMounted) setTempChanged(false);
            }, 1200);
          }
          if (prevHumRef.current !== null && newHum !== null && prevHumRef.current !== newHum) {
            setHumChanged(true);
            setTimeout(() => {
              if (isMounted) setHumChanged(false);
            }, 1200);
          }

          prevTempRef.current = newTemp;
          prevHumRef.current = newHum;

          setTemperature(newTemp);
          setHumidity(newHum);
          setIsValid(newValid);
          setErrorMessage(reading.errorMessage);

          if (reading.timestamp) {
            const formatted = formatTimeOnly(reading.timestamp);
            if (formatted) {
              setLastReadingTime(formatted);
            }
          }

          setIsLive(true);
          if (onReadingUpdate) {
            onReadingUpdate(reading);
          }
        }
      } catch {
        // Retain current readings on transient network error
      }
    };

    const intervalId = setInterval(fetchLatestTelemetry, refreshIntervalMs);
    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, [autoRefresh, deviceId, refreshIntervalMs, onReadingUpdate]);

  const getTempComfort = (temp: number | null) => {
    if (temp === null) return { text: "No Data", color: "text-zinc-500", bg: "bg-zinc-800" };
    if (temp < 0) return { text: "Freezing", color: "text-blue-400", bg: "bg-blue-950" };
    if (temp < 15) return { text: "Cool", color: "text-cyan-400", bg: "bg-cyan-950" };
    if (temp <= 28) return { text: "Optimal", color: "text-emerald-400", bg: "bg-emerald-950" };
    if (temp <= 35) return { text: "Warm", color: "text-amber-400", bg: "bg-amber-950" };
    return { text: "Extreme Heat", color: "text-rose-400", bg: "bg-rose-950" };
  };

  const getHumidityComfort = (hum: number | null) => {
    if (hum === null) return { text: "No Data", color: "text-zinc-500", bg: "bg-zinc-800" };
    if (hum < 25) return { text: "Very Dry", color: "text-amber-400", bg: "bg-amber-950" };
    if (hum <= 65) return { text: "Ideal", color: "text-emerald-400", bg: "bg-emerald-950" };
    if (hum <= 85) return { text: "Humid", color: "text-cyan-400", bg: "bg-cyan-950" };
    return { text: "Extreme Condensation", color: "text-blue-400", bg: "bg-blue-950" };
  };

  const tempStatus = getTempComfort(temperature);
  const humStatus = getHumidityComfort(humidity);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {/* Temperature Card */}
      <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] relative overflow-hidden shadow-lg transition-colors">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#9cb5a6]">
            <Thermometer className="w-4 h-4 text-emerald-400" />
            <span>Ambient Temperature</span>
            {isLive && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-950/90 border border-emerald-500/30 text-emerald-400 font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                LIVE SYNC
              </span>
            )}
          </div>
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-emerald-800/40 ${tempStatus.color} ${tempStatus.bg}`}
          >
            {tempStatus.text}
          </span>
        </div>

        <div className="flex items-baseline gap-2 mb-2">
          {isValid && temperature !== null ? (
            <div className={`flex items-baseline gap-1.5 transition-all duration-300 ${tempChanged ? "scale-105 text-emerald-300" : ""}`}>
              <span className="text-3xl font-extrabold text-white tracking-tight font-mono">
                {temperature.toFixed(1)}
              </span>
              <span className="text-sm font-semibold text-emerald-400">°C</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-zinc-500 text-sm font-medium py-1">
              <AlertCircle className="w-4 h-4 text-amber-500" />
              <span>Sensor Unavailable</span>
            </div>
          )}
        </div>

        <div className="text-[11px] text-[#5f7d6a] flex items-center justify-between">
          <span>Sensor: DHT11 (GPIO 14)</span>
          {lastReadingTime && <span suppressHydrationWarning>Updated: {lastReadingTime}</span>}
        </div>
      </div>

      {/* Relative Humidity Card */}
      <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] relative overflow-hidden shadow-lg transition-colors">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#9cb5a6]">
            <Droplets className="w-4 h-4 text-cyan-400" />
            <span>Relative Humidity</span>
            {isLive && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-cyan-950/90 border border-cyan-500/30 text-cyan-400 font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                LIVE SYNC
              </span>
            )}
          </div>
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-cyan-800/40 ${humStatus.color} ${humStatus.bg}`}
          >
            {humStatus.text}
          </span>
        </div>

        <div className="flex items-baseline gap-2 mb-2">
          {isValid && humidity !== null ? (
            <div className={`flex items-baseline gap-1.5 transition-all duration-300 ${humChanged ? "scale-105 text-cyan-300" : ""}`}>
              <span className="text-3xl font-extrabold text-white tracking-tight font-mono">
                {humidity.toFixed(1)}
              </span>
              <span className="text-sm font-semibold text-cyan-400">% RH</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-zinc-500 text-sm font-medium py-1">
              <AlertCircle className="w-4 h-4 text-amber-500" />
              <span>Sensor Unavailable</span>
            </div>
          )}
        </div>

        <div className="text-[11px] text-[#5f7d6a] flex items-center justify-between">
          <span>Target Range: 40% - 70%</span>
          {errorMessage && <span className="text-rose-400 truncate max-w-[150px]">{errorMessage}</span>}
        </div>
      </div>
    </div>
  );
}
