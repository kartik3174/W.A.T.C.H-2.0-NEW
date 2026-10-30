"use client";

import { useState, useEffect, useRef } from "react";
import { DeviceInfo } from "@watch/shared-types";
import { ConnectionStatusBadge } from "@/components/devices/ConnectionStatusBadge";
import {
  Search,
  Camera,
  ChevronDown,
  X,
  Radio,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Wifi,
} from "lucide-react";

interface DeviceSearchSelectorProps {
  selectedDevice: DeviceInfo | null;
  onSelectDevice: (device: DeviceInfo) => void;
  onClearSelection?: () => void;
  initialOpen?: boolean;
  placeholder?: string;
  autoSelectIfSingle?: boolean;
}

export function DeviceSearchSelector({
  selectedDevice,
  onSelectDevice,
  onClearSelection,
  initialOpen = true,
  placeholder = "Search or select ESP32-CAM from network list (e.g. WATCH-CAM-001 or 192.168.1.150)...",
}: DeviceSearchSelectorProps) {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(
    initialOpen && !selectedDevice
  );
  const [loading, setLoading] = useState(true);
  const [probingIp, setProbingIp] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    reachable?: boolean;
    message?: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch available devices from registry
  const fetchDevices = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/devices");
      if (res.ok) {
        const data = await res.json();
        const list: DeviceInfo[] = data.devices || [];
        setDevices(list);
      }
    } catch {
      // Keep existing list
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDevices();
  }, []);

  // Filter devices in search dropdown
  const filteredDevices = devices.filter((d) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      d.deviceName.toLowerCase().includes(q) ||
      d.deviceId.toLowerCase().includes(q) ||
      (d.ipAddress && d.ipAddress.includes(q))
    );
  });

  const handleSelect = (device: DeviceInfo) => {
    onSelectDevice(device);
    setIsDropdownOpen(false);
    setSearchQuery("");
    setProbeResult(null);
  };

  const handleClear = () => {
    if (onClearSelection) {
      onClearSelection();
    }
    setSearchQuery("");
    setProbeResult(null);
    setIsDropdownOpen(true);
  };

  // Direct IP probe supporting hybrid network topologies (client LAN probe + backend proxy probe)
  const handleProbeIp = async () => {
    if (!searchQuery.trim()) return;
    const cleanIp = searchQuery.replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim();
    setProbingIp(true);
    setProbeResult(null);

    let reachable = false;
    let deviceData: any = null;
    let failureMsg = "";

    // 1. Attempt Client-Side Direct Probe (Browser is on the same private Wi-Fi subnet)
    try {
      const clientCtrl = new AbortController();
      const clientTimeout = setTimeout(() => clientCtrl.abort(), 2000);
      const directRes = await fetch(`http://${cleanIp}/status`, {
        method: "GET",
        signal: clientCtrl.signal,
        mode: "cors",
      });
      clearTimeout(clientTimeout);

      if (directRes.ok) {
        deviceData = await directRes.json();
        reachable = true;
      }
    } catch {
      // Client direct probe failed (e.g. Mixed Content or device not reachable directly)
    }

    // 2. Fallback to Backend Proxy Probe
    if (!reachable) {
      try {
        const res = await fetch(`/api/devices/probe?ip=${encodeURIComponent(cleanIp)}`);
        const data = await res.json();
        if (data.reachable) {
          reachable = true;
          deviceData = data.deviceData;
        } else {
          failureMsg = data.message || `No responsive ESP32-CAM found at ${cleanIp}.`;
        }
      } catch {
        failureMsg = `Could not reach ${cleanIp}. Verify device is powered and connected to Wi-Fi.`;
      }
    }

    try {
      if (reachable) {
        setProbeResult({
          reachable: true,
          message: `ESP32-CAM confirmed on local subnet at ${cleanIp} (${
            deviceData?.deviceName || "WATCH-CAM"
          })`,
        });

        const newDevice: DeviceInfo = {
          deviceId: deviceData?.deviceId || `WATCH-${cleanIp.replace(/\./g, "-")}`,
          deviceName: deviceData?.deviceName || `ESP32-CAM (${cleanIp})`,
          ipAddress: cleanIp,
          status: "online",
          lastSeen: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          streamUrl: `http://${cleanIp}/stream`,
          snapshotUrl: `http://${cleanIp}/capture`,
          isDemo: false,
          metadata: {
            hardwareModel: deviceData?.model || "AI-Thinker ESP32-CAM",
            cameraSensor: "OV2640",
            firmwareVersion: deviceData?.firmwareVersion || "1.0.0",
          },
          capabilities: {
            hasCamera: true,
            hasPIR: true,
            hasDHT11: true,
            hasMicroSD: false,
            supportsMjpegStream: true,
          },
        };

        // Sync with backend registry using authenticated session
        try {
          await fetch("/api/devices/register", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              deviceId: newDevice.deviceId,
              deviceName: newDevice.deviceName,
              ipAddress: cleanIp,
              firmwareVersion: newDevice.metadata.firmwareVersion,
              capabilities: newDevice.capabilities,
              metadata: newDevice.metadata,
            }),
          });
        } catch {
          // In-memory or offline selection still proceeds
        }

        handleSelect(newDevice);
      } else {
        setProbeResult({
          reachable: false,
          message: failureMsg || `No responsive ESP32-CAM found at ${cleanIp}.`,
        });
      }
    } finally {
      setProbingIp(false);
    }
  };

  return (
    <div ref={containerRef} className="relative z-30 space-y-2">
      {/* Search Input Bar */}
      <div className="relative">
        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-400 pointer-events-none">
          <Search className="w-4 h-4" />
        </div>

        <input
          type="text"
          value={searchQuery}
          onFocus={() => setIsDropdownOpen(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setIsDropdownOpen(true);
          }}
          placeholder={
            selectedDevice
              ? `Currently Selected: ${selectedDevice.deviceName} (Click to change camera or search another)...`
              : placeholder
          }
          className="w-full pl-10 pr-28 py-3 rounded-xl bg-[#0f1d14] border border-emerald-700/50 hover:border-emerald-500 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-400/50 shadow-xl font-medium transition-all"
        />

        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          {searchQuery ? (
            <button
              onClick={handleProbeIp}
              disabled={probingIp}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black text-[11px] font-bold transition-colors flex items-center gap-1 shadow-sm"
              title="Probe IP on same network"
            >
              {probingIp ? (
                <RefreshCw className="w-3 h-3 animate-spin" />
              ) : (
                "Probe IP"
              )}
            </button>
          ) : selectedDevice ? (
            <button
              onClick={handleClear}
              className="px-2 py-1 rounded-lg bg-[#14261b] hover:bg-[#1f3829] border border-[#1b3223] text-zinc-400 hover:text-white text-[11px] font-medium flex items-center gap-1 transition-colors"
              title="Change selected camera"
            >
              <X className="w-3 h-3" />
              <span>Change</span>
            </button>
          ) : null}

          <button
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            className="p-1.5 text-zinc-400 hover:text-white transition-colors"
            title={isDropdownOpen ? "Close list" : "Open camera list"}
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${
                isDropdownOpen ? "rotate-180 text-emerald-400" : ""
              }`}
            />
          </button>
        </div>
      </div>

      {/* Probing Feedback */}
      {probeResult && (
        <div
          className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
            probeResult.reachable
              ? "bg-emerald-950/40 border-emerald-600/50 text-emerald-300"
              : "bg-rose-950/40 border-rose-800 text-rose-300"
          }`}
        >
          {probeResult.reachable ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{probeResult.message}</span>
        </div>
      )}

      {/* Dropdown Menu Listing ESP32-CAMs */}
      {isDropdownOpen && (
        <div className="absolute left-0 right-0 mt-1 rounded-xl bg-[#0c1710] border border-emerald-700/60 shadow-2xl overflow-hidden divide-y divide-[#15271c] max-h-80 overflow-y-auto animate-in fade-in zoom-in-95 duration-150">
          <div className="p-2.5 bg-[#08100b] text-[10px] font-bold text-[#5f7d6a] uppercase tracking-wider flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <Camera className="w-3.5 h-3.5" />
              Available ESP32-CAM Nodes ({filteredDevices.length})
            </span>
            <span className="text-[9px] text-[#4d6a57]">Select one device only</span>
          </div>

          {loading ? (
            <div className="p-6 text-center text-xs text-zinc-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
              Scanning for ESP32-CAMs on network...
            </div>
          ) : filteredDevices.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#769381]">
              <AlertTriangle className="w-6 h-6 text-amber-500 mx-auto mb-1.5" />
              No matching ESP32-CAM found for &quot;{searchQuery}&quot;.
              <p className="text-[11px] text-[#5f7d6a] mt-1">
                Type an IP address and click &quot;Probe IP&quot; to connect to a camera on this subnet.
              </p>
            </div>
          ) : (
            filteredDevices.map((device) => {
              const isCurrent = selectedDevice?.deviceId === device.deviceId;
              return (
                <div
                  key={device.deviceId}
                  onClick={() => handleSelect(device)}
                  className={`p-3 hover:bg-[#122217] transition-colors cursor-pointer flex items-center justify-between gap-3 text-xs ${
                    isCurrent
                      ? "bg-[#14261b] border-l-4 border-emerald-500"
                      : ""
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-2 rounded-lg border text-emerald-400 ${
                        isCurrent
                          ? "bg-emerald-950 border-emerald-500"
                          : "bg-[#09110c] border-[#1b3223]"
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white text-xs">
                          {device.deviceName}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 font-mono border border-emerald-800">
                          {device.metadata.cameraSensor || "OV2640"}
                        </span>
                        {isCurrent && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500 text-black font-extrabold uppercase">
                            Selected
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-[#6b8575] font-mono mt-0.5">
                        <span>ID: {device.deviceId}</span>
                        <span>•</span>
                        <span className="text-white">
                          IP: {device.ipAddress || "LAN DHCP"}
                        </span>
                        {device.rssi && (
                          <>
                            <span>•</span>
                            <span className="text-emerald-400">
                              {device.rssi} dBm
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <ConnectionStatusBadge status={device.status} />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelect(device);
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                        isCurrent
                          ? "bg-emerald-500 text-black font-bold"
                          : "bg-[#16271c] hover:bg-emerald-600 hover:text-black text-emerald-300 border border-emerald-700/40"
                      }`}
                    >
                      {isCurrent ? "Active" : "Select Camera"}
                    </button>
                  </div>
                </div>
              );
            })
          )}

          {/* Direct Probe Action for Custom IP */}
          {searchQuery && (
            <div
              onClick={handleProbeIp}
              className="p-3 bg-[#0a140e] hover:bg-[#122217] transition-colors cursor-pointer text-xs flex items-center justify-between text-emerald-400 font-medium"
            >
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 animate-pulse" />
                <span>
                  Probe & Connect to IP &quot;{searchQuery}&quot; directly on LAN
                </span>
              </div>
              <ArrowRight className="w-4 h-4" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
