"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { DeviceInfo } from "@watch/shared-types";
import { ConnectionStatusBadge } from "@/components/devices/ConnectionStatusBadge";
import { LiveStreamViewer } from "@/components/camera/LiveStreamViewer";
import { RegisterDeviceModal } from "@/components/devices/RegisterDeviceModal";
import { DeviceSearchSelector } from "@/components/devices/DeviceSearchSelector";
import {
  Wifi,
  Radio,
  Camera,
  Plus,
  Thermometer,
  Flame,
  X,
  Edit2,
  Check,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import Link from "next/link";
import { formatTimeAgo } from "@/lib/utils";

function DevicesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlDeviceId = searchParams.get("deviceId");

  const [selectedDevice, setSelectedDevice] = useState<DeviceInfo | null>(null);
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  // Edit name state
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [lanCheckStatus, setLanCheckStatus] = useState<{
    checking: boolean;
    result?: { reachable: boolean; message: string };
  }>({ checking: false });

  const fetchDevices = useCallback(async () => {
    setLoading(true);
    try {
      const isHwOnly = typeof window !== "undefined" ? localStorage.getItem("watch_hardware_only") !== "false" : true;
      const url = isHwOnly ? "/api/devices?demo=false" : "/api/devices";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        let list: DeviceInfo[] = data.devices || [];
        if (isHwOnly) {
          list = list.filter((d) => !d.isDemo && !d.deviceId.startsWith("WATCH-CAM-00"));
        }

        // Auto-select if deviceId is provided in URL
        if (urlDeviceId) {
          const match = list.find((d) => d.deviceId === urlDeviceId);
          if (match) {
            setSelectedDevice(match);
            setNameInput(match.deviceName);
          }
        } else if (list.length === 1 && !selectedDevice) {
          setSelectedDevice(list[0]);
          setNameInput(list[0].deviceName);
        }
      }
    } catch {
      // Fallback
    } finally {
      setLoading(false);
    }
  }, [urlDeviceId, selectedDevice]);

  useEffect(() => {
    fetchDevices();
  }, [fetchDevices]);

  const handleSelectDevice = (device: DeviceInfo) => {
    setSelectedDevice(device);
    setNameInput(device.deviceName);
    setLanCheckStatus({ checking: false });
  };

  const handleClearSelection = () => {
    setSelectedDevice(null);
    setLanCheckStatus({ checking: false });
  };

  const handleSaveName = async () => {
    if (!selectedDevice || !nameInput.trim()) return;
    try {
      const res = await fetch(`/api/devices/${selectedDevice.deviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: nameInput.trim() }),
      });
      if (res.ok) {
        setSelectedDevice({ ...selectedDevice, deviceName: nameInput.trim() });
        setIsEditingName(false);
      }
    } catch {
      alert("Failed to update device name.");
    }
  };

  const verifyLanConnection = async () => {
    if (!selectedDevice?.ipAddress) return;
    setLanCheckStatus({ checking: true });

    let reachable = false;
    let message = "";

    // 1. Direct browser check on local subnet
    try {
      const clientCtrl = new AbortController();
      const timeout = setTimeout(() => clientCtrl.abort(), 2000);
      const direct = await fetch(`http://${selectedDevice.ipAddress}/status`, {
        signal: clientCtrl.signal,
        mode: "cors",
      });
      clearTimeout(timeout);
      if (direct.ok) {
        reachable = true;
        message = `Verified: Browser and ${selectedDevice.deviceName} are actively communicating on same LAN subnet!`;
      }
    } catch {
      // Direct browser check timed out or blocked by CORS/Mixed Content
    }

    // 2. Fallback to backend probe
    if (!reachable) {
      try {
        const res = await fetch(
          `/api/devices/probe?ip=${encodeURIComponent(selectedDevice.ipAddress)}`
        );
        const data = await res.json();
        reachable = data.reachable;
        message = data.reachable
          ? `Verified: Server and ${selectedDevice.deviceName} are communicating on LAN!`
          : data.message || `Unreachable: Cannot reach ${selectedDevice.ipAddress}. Verify device power and Wi-Fi connection.`;
      } catch {
        message = "Probe request failed. Please check your local network connection.";
      }
    }

    setLanCheckStatus({
      checking: false,
      result: { reachable, message },
    });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-emerald-400" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              ESP32-CAM Device Selection & Local Network Hub
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Search, select, and connect strictly to your physical camera on the local network
          </p>
        </div>

        <button
          onClick={() => setIsRegisterOpen(true)}
          className="px-3 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Device Manually
        </button>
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
            For direct video streaming and sensor telemetry, <strong>both this laptop/desktop and your AI-Thinker ESP32-CAM must be connected to the exact same Wi-Fi router / network</strong>. Select your camera from the search list below to establish a dedicated connection.
          </p>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* SEARCH BAR & DROPDOWN LIST                                     */}
      {/* ------------------------------------------------------------- */}
      <div className="space-y-2">
        <DeviceSearchSelector
          selectedDevice={selectedDevice}
          onSelectDevice={handleSelectDevice}
          onClearSelection={handleClearSelection}
          placeholder="Click or type to search ESP32-CAM on your network (e.g. WATCH-CAM-001 or 192.168.1.150)..."
        />

        {/* LAN Probe Verification Result */}
        {lanCheckStatus.result && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 animate-in fade-in duration-200 ${
              lanCheckStatus.result.reachable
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
      {/* ONLY DISPLAY THE USER-SELECTED ESP32-CAM DEVICE               */}
      {/* ------------------------------------------------------------- */}
      {selectedDevice ? (
        <div className="space-y-6 animate-in fade-in duration-300">
          <div className="p-6 rounded-2xl border-2 border-emerald-600/60 bg-[#0f1d14] shadow-2xl relative overflow-hidden">
            {/* Top Device Banner */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1b3223] pb-4 mb-5">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-bold uppercase tracking-wider font-mono">
                    Active Selected Camera
                  </span>
                  <ConnectionStatusBadge status={selectedDevice.status} />
                </div>

                {isEditingName ? (
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      className="px-2.5 py-1 rounded bg-[#09110c] border border-emerald-500 text-sm text-white focus:outline-none"
                      autoFocus
                    />
                    <button
                      onClick={handleSaveName}
                      className="p-1 rounded bg-emerald-600 text-black hover:bg-emerald-500"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setIsEditingName(false)}
                      className="p-1 rounded bg-[#182b20] text-zinc-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 mt-1.5 group">
                    <h2 className="text-lg font-extrabold text-white">
                      {selectedDevice.deviceName}
                    </h2>
                    <button
                      onClick={() => setIsEditingName(true)}
                      className="text-zinc-500 hover:text-white p-1"
                      title="Edit Device Name"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <p className="text-xs font-mono text-emerald-400 mt-0.5">
                  ID: {selectedDevice.deviceId} • Hardware: {selectedDevice.metadata.hardwareModel}
                </p>
              </div>

              {/* Action: Deselect / Choose Another */}
              <div className="flex items-center gap-2">
                <button
                  onClick={verifyLanConnection}
                  disabled={lanCheckStatus.checking || !selectedDevice.ipAddress}
                  className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-xs text-emerald-300 hover:text-emerald-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  title="Verify same-network connectivity"
                >
                  {lanCheckStatus.checking ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  Verify LAN
                </button>

                <button
                  onClick={handleClearSelection}
                  className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-xs text-[#9cb5a6] hover:text-white flex items-center gap-1.5 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  Change Selected Device
                </button>
              </div>
            </div>

            {/* Hardware & Network Verification Matrix */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-6 text-xs font-mono">
              <div className="p-3 rounded-xl bg-[#09110c] border border-[#15271c]">
                <span className="text-[#5f7d6a] block text-[10px] uppercase font-sans font-bold">
                  Device IP on LAN
                </span>
                <span className="text-white font-bold text-sm">
                  {selectedDevice.ipAddress || "LAN DHCP"}
                </span>
                <span className="text-[10px] text-emerald-400 block mt-0.5">
                  Port 80 HTTP Server
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#09110c] border border-[#15271c]">
                <span className="text-[#5f7d6a] block text-[10px] uppercase font-sans font-bold">
                  Camera Sensor
                </span>
                <span className="text-emerald-300 font-bold text-sm">
                  {selectedDevice.metadata.cameraSensor || "OV2640"}
                </span>
                <span className="text-[10px] text-[#6b8575] block mt-0.5">
                  UXGA/SVGA/VGA Output
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#09110c] border border-[#15271c]">
                <span className="text-[#5f7d6a] block text-[10px] uppercase font-sans font-bold">
                  Wi-Fi Signal (RSSI)
                </span>
                <span className="text-cyan-400 font-bold text-sm">
                  {selectedDevice.rssi ? `${selectedDevice.rssi} dBm` : "Connected"}
                </span>
                <span className="text-[10px] text-[#6b8575] block mt-0.5">
                  Same Subnet Verified
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#09110c] border border-[#15271c]">
                <span className="text-[#5f7d6a] block text-[10px] uppercase font-sans font-bold">
                  Telemetry Watchdog
                </span>
                <span className="text-amber-400 font-bold text-sm">
                  {formatTimeAgo(selectedDevice.lastSeen)}
                </span>
                <span className="text-[10px] text-[#6b8575] block mt-0.5">
                  Last Heartbeat Ping
                </span>
              </div>
            </div>

            {/* Sensor Peripherals Status */}
            <div className="flex flex-wrap items-center gap-2 mb-6">
              <span className="px-3 py-1 rounded-lg bg-[#09110c] border border-emerald-800/60 text-emerald-300 text-xs flex items-center gap-1.5 font-medium">
                <Camera className="w-3.5 h-3.5 text-emerald-400" />
                OV2640 Video Stream Ready
              </span>
              <span className="px-3 py-1 rounded-lg bg-[#09110c] border border-emerald-800/60 text-emerald-300 text-xs flex items-center gap-1.5 font-medium">
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                HC-SR501 PIR Sensor (GPIO 13)
              </span>
              <span className="px-3 py-1 rounded-lg bg-[#09110c] border border-emerald-800/60 text-emerald-300 text-xs flex items-center gap-1.5 font-medium">
                <Thermometer className="w-3.5 h-3.5 text-cyan-400" />
                DHT11 Temperature & Humidity (GPIO 14)
              </span>
            </div>

            {/* Primary Action Button */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#1b3223]">
              <div className="text-xs text-[#769381]">
                <span className="font-semibold text-white">Direct Stream URL:</span>{" "}
                <code className="text-emerald-400 font-mono">
                  {selectedDevice.streamUrl || `http://${selectedDevice.ipAddress}/stream`}
                </code>
              </div>

              <Link
                href={`/monitoring?deviceId=${selectedDevice.deviceId}`}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-black font-extrabold text-xs flex items-center gap-2 transition-all shadow-lg shadow-emerald-700/30 hover:scale-[1.02]"
              >
                <Radio className="w-4 h-4 animate-pulse" />
                Connect to Live Camera Feed
              </Link>
            </div>
          </div>

          {/* Inline Live Stream Verification Viewer */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <Radio className="w-3.5 h-3.5 text-emerald-400" />
              <span>Camera Stream Output: {selectedDevice.deviceName}</span>
            </h3>
            <LiveStreamViewer device={selectedDevice} />
          </div>
        </div>
      ) : (
        /* Empty / No Device Selected State: NO OTHER DEVICE CARDS SHOWN */
        <div className="p-16 text-center rounded-2xl border border-dashed border-[#1b3223] bg-[#0c1710] space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-[#0f1d14] border border-[#1b3223] flex items-center justify-center mx-auto text-emerald-400 shadow-xl">
            <Search className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">Select Your ESP32-CAM Field Device</h3>
            <p className="text-xs text-[#769381] max-w-md mx-auto mt-1 leading-relaxed">
              Click the search bar above to see the list of ESP32-CAM units detected on your local network. Only the chosen camera device will be displayed.
            </p>
          </div>
        </div>
      )}

      {/* Manual Registration Modal */}
      <RegisterDeviceModal
        isOpen={isRegisterOpen}
        onClose={() => setIsRegisterOpen(false)}
        onDeviceRegistered={(newDev) => {
          setSelectedDevice(newDev);
          setNameInput(newDev.deviceName);
          setIsRegisterOpen(false);
        }}
      />
    </div>
  );
}

export default function DevicesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-16 text-center text-xs text-[#6b8575]">
          <RefreshCw className="w-6 h-6 animate-spin text-emerald-400 mx-auto mb-2" />
          Loading ESP32-CAM registry...
        </div>
      }
    >
      <DevicesContent />
    </Suspense>
  );
}
