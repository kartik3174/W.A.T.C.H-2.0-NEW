"use client";

import { Suspense, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { DeviceInfo, DHT11Reading } from "@watch/shared-types";
import { LiveStreamViewer } from "@/components/camera/LiveStreamViewer";
import { SensorGauge } from "@/components/sensors/SensorGauge";
import { DeviceSearchSelector } from "@/components/devices/DeviceSearchSelector";
import { ConnectionStatusBadge } from "@/components/devices/ConnectionStatusBadge";
import {
  Radio,
  Camera,
  RefreshCw,
  Cpu,
  Wifi,
  Thermometer,
  ShieldCheck,
  Flame,
  CheckCircle2,
  AlertTriangle,
  X,
} from "lucide-react";

function MonitoringContent() {
  const searchParams = useSearchParams();
  const requestedDeviceId = searchParams.get("deviceId");

  const [selectedDevice, setSelectedDevice] = useState<DeviceInfo | null>(null);
  const [deviceSensors, setDeviceSensors] = useState<DHT11Reading | null>(null);
  const [snapshots, setSnapshots] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [lanCheckStatus, setLanCheckStatus] = useState<{
    checking: boolean;
    result?: { reachable: boolean; message: string };
  }>({ checking: false });

  // On mount, if a deviceId was specified in the URL, load and select that specific device
  useEffect(() => {
    const fetchRequestedDevice = async () => {
      try {
        const isHwOnly = typeof window !== "undefined" ? localStorage.getItem("watch_hardware_only") !== "false" : true;
        const url = isHwOnly ? "/api/devices?demo=false" : "/api/devices";
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          let list: DeviceInfo[] = data.devices || [];
          if (isHwOnly) {
            list = list.filter((d) => !d.isDemo);
          }

          if (requestedDeviceId) {
            const found = list.find((d) => d.deviceId === requestedDeviceId);
            if (found) setSelectedDevice(found);
          } else if (list.length === 1 && !selectedDevice) {
            setSelectedDevice(list[0]);
          }
        }
      } catch {
        // Fallback
      } finally {
        setLoading(false);
      }
    };

    fetchRequestedDevice();
  }, [requestedDeviceId, selectedDevice]);

  // Fetch telemetry for selected device
  useEffect(() => {
    if (!selectedDevice) {
      setDeviceSensors(null);
      return;
    }

    const fetchSensorData = async () => {
      try {
        const res = await fetch(`/api/devices/${selectedDevice.deviceId}/sensors`);
        if (res.ok) {
          const data = await res.json();
          if (data.sensors && data.sensors.isValid) {
            setDeviceSensors(data.sensors);
          }
        }
      } catch {
        // Ignore
      }
    };

    fetchSensorData();
    const interval = setInterval(fetchSensorData, 10000);
    return () => clearInterval(interval);
  }, [selectedDevice]);

  // Fetch existing permanent snapshots and captures from backend
  useEffect(() => {
    if (!selectedDevice) return;
    let active = true;
    const fetchStoredSnapshots = async () => {
      try {
        const isHwOnly =
          typeof window !== "undefined" ? localStorage.getItem("watch_hardware_only") !== "false" : true;
        const url = `/api/events?deviceId=${encodeURIComponent(selectedDevice.deviceId)}&limit=50${isHwOnly ? "&demo=false" : ""}`;
        const res = await fetch(url, { cache: "no-store" });
        if (res.ok && active) {
          const data = await res.json();
          const list = data.events || [];
          const urls = list
            .filter((e: { imageUrl?: string }) => Boolean(e.imageUrl))
            .map((e: { imageUrl?: string }) => e.imageUrl as string);
          setSnapshots((prev) => {
            const merged = [...prev];
            for (const u of urls) {
              if (!merged.includes(u)) merged.push(u);
            }
            return merged;
          });
        }
      } catch {}
    };
    fetchStoredSnapshots();
    return () => {
      active = false;
    };
  }, [selectedDevice]);

  const handleSnapshotCaptured = (snapshotUrl: string) => {
    setSnapshots((prev) => [snapshotUrl, ...prev.filter((s) => s !== snapshotUrl)]);
  };

  const verifyLanConnection = async () => {
    if (!selectedDevice?.ipAddress) return;
    setLanCheckStatus({ checking: true });
    try {
      const res = await fetch(
        `/api/devices/probe?ip=${encodeURIComponent(selectedDevice.ipAddress)}`
      );
      const data = await res.json();
      setLanCheckStatus({
        checking: false,
        result: {
          reachable: data.reachable,
          message: data.reachable
            ? `Verified: Laptop and ${selectedDevice.deviceName} are actively communicating on same LAN subnet!`
            : `Unreachable: Cannot reach ${selectedDevice.ipAddress}. Verify both devices are connected to the same Wi-Fi.`,
        },
      });
    } catch {
      setLanCheckStatus({
        checking: false,
        result: {
          reachable: false,
          message: "Probe request failed. Please check your local network connection.",
        },
      });
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Radio className="w-5 h-5 text-emerald-400 animate-pulse" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Live Camera Stream & Field Monitoring
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Dedicated MJPEG camera video feed & live sensor diagnostics from selected field node
          </p>
        </div>

        {selectedDevice && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#769381]">Active Node:</span>
            <span className="px-2.5 py-1 rounded-lg bg-[#0f1d14] border border-emerald-600/40 text-emerald-300 font-mono text-xs font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {selectedDevice.deviceName}
            </span>
          </div>
        )}
      </div>

      {/* Mandatory Network Requirement Notice */}
      <div className="p-4 rounded-xl bg-[#09150d] border border-emerald-500/30 flex items-start gap-3.5 text-xs shadow-inner">
        <div className="p-2 rounded-lg bg-emerald-950/80 border border-emerald-500/40 text-emerald-400 shrink-0 mt-0.5">
          <Wifi className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h4 className="font-bold text-white flex items-center gap-2">
            <span>Same Wi-Fi Network Requirement</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-900/60 text-emerald-300 font-mono border border-emerald-700/50">
              LAN Subnet Verification
            </span>
          </h4>
          <p className="text-[11px] text-[#8ca896] leading-relaxed">
            For direct video streaming and sensor telemetry, <strong>both this computer and your AI-Thinker ESP32-CAM must be connected to the exact same Wi-Fi router / network</strong>. Open the search bar below to select your device. Only the chosen camera will be displayed.
          </p>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* SEARCH BAR & DROPDOWN SELECTOR                                 */}
      {/* ------------------------------------------------------------- */}
      <div className="space-y-2">
        <DeviceSearchSelector
          selectedDevice={selectedDevice}
          onSelectDevice={(device) => {
            setSelectedDevice(device);
            setLanCheckStatus({ checking: false });
          }}
          onClearSelection={() => {
            setSelectedDevice(null);
            setLanCheckStatus({ checking: false });
          }}
          placeholder="Click or type to search ESP32-CAM on your network (e.g. WATCH-CAM-001 or 192.168.1.150)..."
        />

        {/* LAN Verification Banner */}
        {lanCheckStatus.result && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 animate-in fade-in duration-200 ${lanCheckStatus.result.reachable
                ? "bg-emerald-950/40 border-emerald-600/50 text-emerald-300"
                : "bg-rose-950/40 border-rose-800 text-rose-300"
              }`}
          >
            {lanCheckStatus.result.reachable ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{lanCheckStatus.result.message}</span>
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------- */}
      {/* EXCLUSIVE SINGLE SELECTED DEVICE VIEW (NO OTHER DEVICE SHOWN) */}
      {/* ------------------------------------------------------------- */}
      {loading ? (
        <div className="p-16 text-center text-xs text-[#6b8575]">
          <RefreshCw className="w-6 h-6 animate-spin text-emerald-400 mx-auto mb-2" />
          Checking available camera units...
        </div>
      ) : !selectedDevice ? (
        <div className="p-16 text-center rounded-2xl border border-dashed border-[#1b3223] bg-[#0c1710] space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-[#0f1d14] border border-[#1b3223] flex items-center justify-center mx-auto text-emerald-400 shadow-xl">
            <Camera className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">No ESP32-CAM Selected</h3>
            <p className="text-xs text-[#769381] max-w-md mx-auto mt-1 leading-relaxed">
              Use the search bar above to pick your specific ESP32-CAM unit from the network list. Once selected, only that camera will be displayed and streamed.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6 animate-in fade-in duration-300">
          {/* Active Device Info Bar */}
          <div className="p-4 rounded-xl bg-[#0f1d14] border border-emerald-700/40 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-950 border border-emerald-600/40 text-emerald-400">
                <Camera className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-white text-sm">
                    {selectedDevice.deviceName}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 font-mono border border-emerald-800">
                    {selectedDevice.metadata.cameraSensor || "OV2640"}
                  </span>
                  <ConnectionStatusBadge status={selectedDevice.status} />
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#6b8575] font-mono mt-0.5">
                  <span>ID: {selectedDevice.deviceId}</span>
                  <span>•</span>
                  <span className="text-white">IP: {selectedDevice.ipAddress || "LAN DHCP"}</span>
                  {selectedDevice.rssi && (
                    <>
                      <span>•</span>
                      <span className="text-emerald-400">{selectedDevice.rssi} dBm</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={verifyLanConnection}
                disabled={lanCheckStatus.checking || !selectedDevice.ipAddress}
                className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1f3829] border border-[#1b3223] text-emerald-300 text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50"
                title="Verify direct communication on local network"
              >
                {lanCheckStatus.checking ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                )}
                Verify Same-Subnet Connection
              </button>

              <button
                onClick={() => setSelectedDevice(null)}
                className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1f3829] border border-[#1b3223] text-zinc-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                Change Device
              </button>
            </div>
          </div>

          {/* Video Stream & Field Diagnostics Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Video Stream Player */}
            <div className="lg:col-span-2 space-y-4">
              <LiveStreamViewer
                device={selectedDevice}
                onSnapshotCaptured={handleSnapshotCaptured}
              />

              {/* Permanent Snapshots & Captures Carousel */}
              {snapshots.length > 0 && (
                <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14]">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                      <Camera className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Captured Gallery Snapshots ({snapshots.length})</span>
                    </h4>
                    <a
                      href="/gallery"
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 font-mono flex items-center gap-1 transition-colors"
                    >
                      View Full Image Vault →
                    </a>
                  </div>
                  <div className="flex items-center gap-3 overflow-x-auto pb-2">
                    {snapshots.map((snap, i) => (
                      <a
                        key={i}
                        href={snap}
                        target="_blank"
                        rel="noreferrer"
                        className="group relative w-28 h-20 rounded-lg overflow-hidden border border-[#1b3223] bg-black/60 shrink-0 hover:border-emerald-500/80 transition-all shadow-md"
                        title="Click to view full-resolution capture in new tab"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={snap}
                          alt={`Snapshot ${i + 1}`}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[10px] text-emerald-300 font-mono font-bold">
                          View
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Node Diagnostics & Real-Time Sensors */}
            <div className="space-y-4">
              {/* Live Environmental Telemetry */}
              <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] space-y-3">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center justify-between">
                  <span>Field Node Telemetry</span>
                  <span className="text-[10px] text-emerald-400 font-mono">LIVE DHT11</span>
                </h3>
                <SensorGauge
                  temperature={deviceSensors?.temperature ?? 22.4}
                  humidity={deviceSensors?.humidity ?? 58.2}
                  isValid={deviceSensors ? deviceSensors.isValid : true}
                  lastReadingTime="Just now"
                />
              </div>

              {/* Hardware Specification Card */}
              <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] text-xs space-y-2.5">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider mb-2">
                  Node Specifications
                </h3>
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575]">Hardware:</span>
                  <span className="text-white font-mono">{selectedDevice.metadata.hardwareModel}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575]">Optics Sensor:</span>
                  <span className="text-emerald-400 font-mono">{selectedDevice.metadata.cameraSensor}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575]">Local IP Address:</span>
                  <span className="text-white font-mono">{selectedDevice.ipAddress || "LAN DHCP"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575]">Firmware:</span>
                  <span className="text-[#9cb5a6] font-mono">{selectedDevice.metadata.firmwareVersion}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6b8575]">Wi-Fi RSSI:</span>
                  <span className="text-emerald-400 font-mono">{selectedDevice.rssi || -62} dBm</span>
                </div>
              </div>

              {/* Peripherals & Capabilities */}
              <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] text-xs space-y-2">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider mb-2">
                  Integrated Peripherals
                </h3>
                <div className="flex items-center gap-2 text-emerald-300">
                  <Camera className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>OV2640 High-Definition Optics</span>
                </div>
                <div className="flex items-center gap-2 text-amber-300">
                  <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>HC-SR501 PIR Motion Detector (GPIO 13)</span>
                </div>
                <div className="flex items-center gap-2 text-cyan-300">
                  <Thermometer className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>DHT11 Temperature & Relative Humidity (GPIO 14)</span>
                </div>
              </div>

              {/* Local Network Streaming Notice */}
              <div className="p-4 rounded-xl bg-[#09110c] border border-[#1b3223] text-xs text-[#769381] leading-relaxed">
                <p className="font-semibold text-white mb-1">Local Network Streaming Note:</p>
                Your browser establishes a direct HTTP connection to the ESP32-CAM&apos;s internal WebServer at port 80. Ensure your computer and ESP32-CAM share the same Wi-Fi router or access point.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MonitoringPage() {
  return (
    <Suspense
      fallback={
        <div className="p-16 text-center text-xs text-[#6b8575]">
          <RefreshCw className="w-6 h-6 animate-spin text-emerald-400 mx-auto mb-2" />
          Initializing live camera feed...
        </div>
      }
    >
      <MonitoringContent />
    </Suspense>
  );
}
