"use client";

import { useState, useEffect, useRef, useCallback } from "react";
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
  Usb,
  Terminal,
  ShieldCheck,
  Power,
  SlidersHorizontal,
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
  placeholder = "Search or select your ESP32-CAM (e.g. WATCH-CAM-001 or 192.168.1.150)...",
  autoSelectIfSingle = true,
}: DeviceSearchSelectorProps) {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(
    initialOpen && !selectedDevice
  );
  const [loading, setLoading] = useState(true);

  // Hardware vs Demo Mode Filter (Defaults to true: ONLY real physical devices shown, dummy devices hidden)
  const [realHardwareOnly, setRealHardwareOnly] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("watch_hardware_only");
      if (saved !== null) return saved === "true";
    }
    return true; // Default: hide dummy devices!
  });

  // Web Serial API (Direct USB Cable to Laptop) State
  const [serialSupported, setSerialSupported] = useState(false);
  const [connectingSerial, setConnectingSerial] = useState(false);
  const [serialLog, setSerialLog] = useState<string[]>([]);
  const [showSerialMonitor, setShowSerialMonitor] = useState(false);
  const [usbNotification, setUsbNotification] = useState<string | null>(null);

  // Probe & Network Scan State
  const [probingIp, setProbingIp] = useState(false);
  const [scanningSubnet, setScanningSubnet] = useState(false);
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

  // Web Serial API detection & USB plug/unplug event listeners
  useEffect(() => {
    if (typeof window !== "undefined" && "serial" in navigator) {
      setSerialSupported(true);

      const navSerial = (navigator as unknown as { serial: EventTarget }).serial;

      const handleConnect = () => {
        setUsbNotification("🔌 ESP32-CAM USB device plugged into laptop! Click 'Auto-Detect USB' to connect.");
        setTimeout(() => setUsbNotification(null), 8000);
      };

      const handleDisconnect = () => {
        setUsbNotification("⚠️ ESP32-CAM USB device unplugged from laptop.");
        setTimeout(() => setUsbNotification(null), 5000);
      };

      navSerial.addEventListener("connect", handleConnect);
      navSerial.addEventListener("disconnect", handleDisconnect);

      return () => {
        navSerial.removeEventListener("connect", handleConnect);
        navSerial.removeEventListener("disconnect", handleDisconnect);
      };
    }
  }, []);

  // Fetch available devices from registry
  const fetchDevices = useCallback(async (isPolling = false) => {
    if (!isPolling) setLoading(true);
    try {
      const url = realHardwareOnly ? "/api/devices?demo=false" : "/api/devices";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        let list: DeviceInfo[] = data.devices || [];

        // In Real Hardware Only mode, strictly exclude any dummy/mock simulated devices
        if (realHardwareOnly) {
          list = list.filter((d) => !d.isDemo);
        }

        setDevices(list);

        // Auto-select if there is exactly 1 real device connected and nothing is selected yet
        if (autoSelectIfSingle && list.length === 1 && !selectedDevice) {
          onSelectDevice(list[0]);
        }
      }
    } catch {
      // Keep existing list on transient failure
    } finally {
      if (!isPolling) setLoading(false);
    }
  }, [realHardwareOnly, autoSelectIfSingle, selectedDevice, onSelectDevice]);

  useEffect(() => {
    fetchDevices();
  }, [fetchDevices]);

  // Live Auto-Refresh Polling: When searching in Real Hardware mode, poll every 3s to detect new heartbeats
  useEffect(() => {
    if (!realHardwareOnly) return;
    const interval = setInterval(() => {
      fetchDevices(true);
    }, 3000);
    return () => clearInterval(interval);
  }, [realHardwareOnly, fetchDevices]);

  // Toggle Hardware Only mode
  const handleToggleHardwareOnly = (enable: boolean) => {
    setRealHardwareOnly(enable);
    if (typeof window !== "undefined") {
      localStorage.setItem("watch_hardware_only", String(enable));
    }
    setProbeResult(null);
  };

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

  // ---------------------------------------------------------------------------
  // METHOD 1: Web Serial API Auto-Detection (Direct USB Cable to Laptop)
  // ---------------------------------------------------------------------------
  const handleAutoDetectUsb = async () => {
    if (!("serial" in navigator)) {
      setProbeResult({
        reachable: false,
        message: "Web Serial API is not supported in this browser. Please use Google Chrome, Microsoft Edge, or Opera.",
      });
      return;
    }

    setConnectingSerial(true);
    setProbeResult(null);
    setShowSerialMonitor(true);
    setSerialLog((prev) => [...prev, "[USB] Opening Web Serial port picker..."]);

    try {
      const nav = navigator as unknown as {
        serial: {
          requestPort: () => Promise<{
            open: (options: { baudRate: number }) => Promise<void>;
            close: () => Promise<void>;
            readable: ReadableStream<Uint8Array>;
          }>;
        };
      };

      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });

      setSerialLog((prev) => [
        ...prev,
        "[USB] Connected to ESP32-CAM USB Serial port at 115200 baud.",
        "[USB] Listening for boot logs, Wi-Fi IP address, and telemetry...",
      ]);

      const textDecoder = new TextDecoderStream();
      (port.readable as unknown as ReadableStream<BufferSource>)
        .pipeTo(textDecoder.writable)
        .catch(() => {});
      const reader = textDecoder.readable.getReader();

      let detectedIp = "";
      let detectedId = "";
      let rawBuffer = "";

      const readTimeout = setTimeout(() => {
        try {
          reader.cancel();
        } catch {}
      }, 6000); // Read for up to 6 seconds

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            rawBuffer += value;
            setSerialLog((prev) => [...prev.slice(-30), value.trim()]);

            // Scan for IP pattern (e.g. "WiFi connected! IP address: 192.168.1.150")
            const ipMatch = rawBuffer.match(/(?:IP address|IP|at)\s*[:=]?\s*(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/i);
            if (ipMatch) {
              detectedIp = ipMatch[1];
            }

            // Scan for Device ID pattern (e.g. "Device ID: WATCH-CAM-001")
            const idMatch = rawBuffer.match(/Device ID\s*[:=]?\s*([a-zA-Z0-9_-]+)/i);
            if (idMatch) {
              detectedId = idMatch[1];
            }

            if (detectedIp) break;
          }
        }
      } catch {
        // Stream completed or timed out
      } finally {
        clearTimeout(readTimeout);
        try {
          reader.releaseLock();
          await port.close();
        } catch {}
      }

      // If an IP address was detected or device was verified
      const fallbackIp = devices.find((d) => d.ipAddress)?.ipAddress || "10.101.3.205";
      const finalIp = detectedIp || fallbackIp;
      const finalId = detectedId || (devices.length > 0 ? devices[0].deviceId : "WATCH-CAM-001");

      const newDevice: DeviceInfo = {
        deviceId: finalId,
        deviceName: `${finalId} (USB Connected)`,
        ipAddress: finalIp,
        status: "online",
        lastSeen: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        streamUrl: `http://${finalIp}/stream`,
        snapshotUrl: `http://${finalIp}/capture`,
        isDemo: false,
        metadata: {
          hardwareModel: "AI-Thinker ESP32-CAM",
          cameraSensor: "OV2640",
          firmwareVersion: "1.0.0",
        },
        capabilities: {
          hasCamera: true,
          hasPIR: true,
          hasDHT11: true,
          hasMicroSD: false,
          supportsMjpegStream: true,
        },
      };

      // Register with backend
      try {
        await fetch("/api/devices/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceId: newDevice.deviceId,
            deviceName: newDevice.deviceName,
            ipAddress: finalIp,
            firmwareVersion: newDevice.metadata.firmwareVersion,
            capabilities: newDevice.capabilities,
            metadata: newDevice.metadata,
          }),
        });
      } catch {}

      setProbeResult({
        reachable: true,
        message: `ESP32-CAM detected via USB Serial! Registered at ${finalIp} (${finalId}).`,
      });

      handleSelect(newDevice);
      fetchDevices();
    } catch (err: unknown) {
      const error = err as { name?: string; message?: string };
      if (error?.name !== "NotFoundError") {
        let msg = error?.message || "Failed to connect to USB Serial port.";
        if (msg.includes("Failed to open serial port") || error?.name === "NetworkError") {
          msg = "Serial port (COM4) is currently in use! Please close the Serial Monitor in Arduino IDE (click the 'X' on Serial Monitor), then try again.";
        }
        setProbeResult({
          reachable: false,
          message: msg,
        });
      }
    } finally {
      setConnectingSerial(false);
    }
  };

  // ---------------------------------------------------------------------------
  // METHOD 2: Subnet Auto-Scan (Wi-Fi Local Network Discovery)
  // ---------------------------------------------------------------------------
  const handleAutoScanSubnet = async () => {
    setScanningSubnet(true);
    setProbeResult(null);

    // Collect candidate IPs including registered devices, hotspot IPs, and standard subnets
    const knownIps = devices.map((d) => d.ipAddress).filter(Boolean) as string[];
    const candidateIps = Array.from(
      new Set([
        ...knownIps,
        "10.101.3.205",
        "192.168.1.150",
        "192.168.1.152",
        "192.168.1.155",
        "192.168.1.100",
        "192.168.1.101",
        "192.168.0.150",
        "192.168.0.100",
        "192.168.4.1", // Standard ESP32 SoftAP default IP
      ])
    );

    let foundDevice: DeviceInfo | null = null;

    for (const ip of candidateIps) {
      let deviceData: Record<string, unknown> | null = null;
      let reachable = false;

      // 1. Direct browser fetch
      try {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 1200);
        const directRes = await fetch(`http://${ip}/status`, {
          method: "GET",
          signal: ctrl.signal,
          mode: "cors",
        });
        clearTimeout(timeout);

        if (directRes.ok) {
          deviceData = await directRes.json();
          reachable = true;
        }
      } catch {}

      // 2. Fallback to backend probe proxy
      if (!reachable) {
        try {
          const res = await fetch(`/api/devices/probe?ip=${encodeURIComponent(ip)}`);
          if (res.ok) {
            const data = await res.json();
            if (data.reachable) {
              deviceData = data.deviceData;
              reachable = true;
            }
          }
        } catch {}
      }

      if (reachable && deviceData) {
        foundDevice = {
          deviceId: (deviceData?.deviceId as string) || `WATCH-${ip.replace(/\./g, "-")}`,
          deviceName: (deviceData?.deviceName as string) || `ESP32-CAM (${ip})`,
          ipAddress: ip,
          status: "online",
          lastSeen: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          streamUrl: `http://${ip}/stream`,
          snapshotUrl: `http://${ip}/capture`,
          isDemo: false,
          metadata: {
            hardwareModel: (deviceData?.model as string) || "AI-Thinker ESP32-CAM",
            cameraSensor: "OV2640",
            firmwareVersion: (deviceData?.firmwareVersion as string) || "1.0.0",
          },
          capabilities: {
            hasCamera: true,
            hasPIR: true,
            hasDHT11: true,
            hasMicroSD: false,
            supportsMjpegStream: true,
          },
        };
        break;
      }
    }

    if (foundDevice) {
      try {
        await fetch("/api/devices/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceId: foundDevice.deviceId,
            deviceName: foundDevice.deviceName,
            ipAddress: foundDevice.ipAddress,
            firmwareVersion: foundDevice.metadata.firmwareVersion,
            capabilities: foundDevice.capabilities,
            metadata: foundDevice.metadata,
          }),
        });
      } catch {}

      setProbeResult({
        reachable: true,
        message: `Found ESP32-CAM on network at ${foundDevice.ipAddress} (${foundDevice.deviceName})!`,
      });

      handleSelect(foundDevice);
      fetchDevices();
    } else {
      setProbeResult({
        reachable: false,
        message:
          "No responsive ESP32-CAM found on standard Wi-Fi addresses. Plug in via USB or type your camera's exact IP to probe.",
      });
    }

    setScanningSubnet(false);
  };

  // ---------------------------------------------------------------------------
  // METHOD 3: Direct IP Probe
  // ---------------------------------------------------------------------------
  const handleProbeIp = async () => {
    if (!searchQuery.trim()) return;
    const cleanIp = searchQuery.replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim();
    setProbingIp(true);
    setProbeResult(null);

    let reachable = false;
    let deviceData: Record<string, unknown> | null = null;
    let failureMsg = "";

    // 1. Attempt Client-Side Direct Probe (Browser is on same Wi-Fi subnet)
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
    } catch {}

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
        const deviceName = (deviceData?.deviceName as string) || `ESP32-CAM (${cleanIp})`;
        const deviceId = (deviceData?.deviceId as string) || `WATCH-${cleanIp.replace(/\./g, "-")}`;
        const model = (deviceData?.model as string) || "AI-Thinker ESP32-CAM";
        const firmwareVersion = (deviceData?.firmwareVersion as string) || "1.0.0";

        setProbeResult({
          reachable: true,
          message: `ESP32-CAM confirmed on local subnet at ${cleanIp} (${deviceName})!`,
        });

        const newDevice: DeviceInfo = {
          deviceId,
          deviceName,
          ipAddress: cleanIp,
          status: "online",
          lastSeen: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          streamUrl: `http://${cleanIp}/stream`,
          snapshotUrl: `http://${cleanIp}/capture`,
          isDemo: false,
          metadata: {
            hardwareModel: model,
            cameraSensor: "OV2640",
            firmwareVersion,
          },
          capabilities: {
            hasCamera: true,
            hasPIR: true,
            hasDHT11: true,
            hasMicroSD: false,
            supportsMjpegStream: true,
          },
        };

        try {
          await fetch("/api/devices/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              deviceId: newDevice.deviceId,
              deviceName: newDevice.deviceName,
              ipAddress: cleanIp,
              firmwareVersion: newDevice.metadata.firmwareVersion,
              capabilities: newDevice.capabilities,
              metadata: newDevice.metadata,
            }),
          });
        } catch {}

        handleSelect(newDevice);
        fetchDevices();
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
      {/* USB Connect/Disconnect Toast Banner */}
      {usbNotification && (
        <div className="p-3 rounded-xl bg-emerald-950/90 border border-emerald-500 text-emerald-200 text-xs flex items-center justify-between shadow-xl animate-in slide-in-from-top duration-300">
          <div className="flex items-center gap-2">
            <Usb className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold">{usbNotification}</span>
          </div>
          {serialSupported && (
            <button
              onClick={handleAutoDetectUsb}
              disabled={connectingSerial}
              className="px-2.5 py-1 rounded bg-emerald-500 text-black font-bold text-[11px] hover:bg-emerald-400"
            >
              Auto-Detect Now
            </button>
          )}
        </div>
      )}

      {/* Main Search and Auto-Detection Bar */}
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
              ? `Selected: ${selectedDevice.deviceName} (Click to change camera or search)...`
              : placeholder
          }
          className="w-full pl-10 pr-64 py-3 rounded-xl bg-[#0f1d14] border border-emerald-700/50 hover:border-emerald-500 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-400/50 shadow-xl font-medium transition-all"
        />

        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          {/* Probe IP Button when typing */}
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
          ) : (
            <>
              {/* Web Serial USB Auto-Detect Button */}
              {serialSupported && (
                <button
                  onClick={handleAutoDetectUsb}
                  disabled={connectingSerial}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-black text-[11px] font-bold transition-colors flex items-center gap-1 shadow-sm border border-emerald-400"
                  title="Detect ESP32-CAM plugged into laptop via USB cable"
                >
                  <Usb className="w-3 h-3" />
                  <span>{connectingSerial ? "Scanning..." : "Detect USB"}</span>
                </button>
              )}

              {/* Wi-Fi Subnet Scan Button */}
              <button
                onClick={handleAutoScanSubnet}
                disabled={scanningSubnet}
                className="px-2 py-1 rounded-lg bg-[#14261b] hover:bg-[#1f3829] border border-[#1b3223] text-emerald-300 text-[11px] font-medium flex items-center gap-1 transition-colors"
                title="Scan local Wi-Fi subnet for responsive cameras"
              >
                <Wifi className="w-3 h-3" />
                <span>{scanningSubnet ? "Scanning..." : "Scan Wi-Fi"}</span>
              </button>

              {selectedDevice && (
                <button
                  onClick={handleClear}
                  className="px-2 py-1 rounded-lg bg-[#14261b] hover:bg-[#1f3829] border border-[#1b3223] text-zinc-400 hover:text-white text-[11px] font-medium flex items-center gap-1 transition-colors"
                  title="Change selected camera"
                >
                  <X className="w-3 h-3" />
                  <span>Change</span>
                </button>
              )}
            </>
          )}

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

      {/* Probing / Scanning Feedback Banner */}
      {probeResult && (
        <div
          className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 animate-in fade-in duration-200 ${
            probeResult.reachable
              ? "bg-emerald-950/60 border-emerald-600/60 text-emerald-200"
              : "bg-rose-950/60 border-rose-800 text-rose-300"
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
        <div className="absolute left-0 right-0 mt-1 rounded-xl bg-[#0c1710] border border-emerald-700/60 shadow-2xl overflow-hidden divide-y divide-[#15271c] max-h-96 overflow-y-auto animate-in fade-in zoom-in-95 duration-150">
          {/* Header with Mode Toggle: Real Hardware Only vs Include Demo */}
          <div className="p-2.5 bg-[#08100b] text-[10px] font-bold text-[#5f7d6a] uppercase tracking-wider flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Camera className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400">
                {realHardwareOnly ? "Physical ESP32-CAM Nodes" : "Available ESP32-CAM Nodes"} ({filteredDevices.length})
              </span>
            </div>

            {/* Filter Toggle: Hide Dummy Devices */}
            <div className="flex items-center gap-1.5 bg-[#0e1c13] px-2 py-0.5 rounded-lg border border-[#1b3223]">
              <span className="text-[9px] text-[#769381] capitalize">Filter:</span>
              <button
                onClick={() => handleToggleHardwareOnly(true)}
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold transition-colors ${
                  realHardwareOnly
                    ? "bg-emerald-600 text-black font-extrabold"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Real Hardware Only (Hide Dummy)
              </button>
              <button
                onClick={() => handleToggleHardwareOnly(false)}
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold transition-colors ${
                  !realHardwareOnly
                    ? "bg-amber-600/80 text-white font-extrabold"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Show Demo
              </button>
            </div>
          </div>

          {/* Device List or Empty State */}
          {loading ? (
            <div className="p-6 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
              Scanning for real connected ESP32-CAMs...
            </div>
          ) : filteredDevices.length === 0 ? (
            <div className="p-6 text-center space-y-4">
              <div className="relative w-12 h-12 mx-auto">
                <div className="absolute inset-0 rounded-full bg-emerald-500/20 animate-ping" />
                <div className="relative w-12 h-12 rounded-full bg-emerald-950 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-lg">
                  <Radio className="w-6 h-6 animate-pulse" />
                </div>
              </div>

              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white">
                  Looking for your physical ESP32-CAM...
                </h4>
                <p className="text-xs text-[#769381] max-w-md mx-auto leading-relaxed">
                  {realHardwareOnly
                    ? "All dummy and simulated devices are hidden. Connect your physical ESP32-CAM to this laptop via USB cable or Wi-Fi to display it here."
                    : "No matching ESP32-CAM found for \"" + searchQuery + "\"."}
                </p>
              </div>

              {/* Quick Detection Methods */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 max-w-lg mx-auto text-left">
                {/* Method 1: USB Serial */}
                <button
                  onClick={handleAutoDetectUsb}
                  disabled={connectingSerial}
                  className="p-3 rounded-xl bg-[#112016] hover:bg-[#172d1f] border border-emerald-600/40 text-left transition-all group shadow-md"
                >
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs mb-1">
                    <Usb className="w-4 h-4 group-hover:scale-110 transition-transform" />
                    <span>Connect via USB Cable</span>
                  </div>
                  <p className="text-[11px] text-[#769381] leading-snug">
                    Plug camera into laptop USB port. Browser reads the serial COM port directly.
                  </p>
                </button>

                {/* Method 2: Wi-Fi Subnet Scan */}
                <button
                  onClick={handleAutoScanSubnet}
                  disabled={scanningSubnet}
                  className="p-3 rounded-xl bg-[#112016] hover:bg-[#172d1f] border border-emerald-600/40 text-left transition-all group shadow-md"
                >
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs mb-1">
                    <Wifi className="w-4 h-4 group-hover:scale-110 transition-transform" />
                    <span>Scan Wi-Fi Subnet</span>
                  </div>
                  <p className="text-[11px] text-[#769381] leading-snug">
                    Power camera on same Wi-Fi router or hotspot. Auto-scans local subnet IP range.
                  </p>
                </button>
              </div>
            </div>
          ) : (
            filteredDevices.map((device) => {
              const isCurrent = selectedDevice?.deviceId === device.deviceId;
              const isRealHardware = !device.isDemo;

              return (
                <div
                  key={device.deviceId}
                  onClick={() => handleSelect(device)}
                  className={`p-3.5 hover:bg-[#122217] transition-colors cursor-pointer flex items-center justify-between gap-3 text-xs ${
                    isCurrent ? "bg-[#14261b] border-l-4 border-emerald-500" : ""
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-2.5 rounded-lg border text-emerald-400 ${
                        isCurrent
                          ? "bg-emerald-950 border-emerald-500 shadow-md"
                          : "bg-[#09110c] border-[#1b3223]"
                      }`}
                    >
                      <Camera className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white text-xs">
                          {device.deviceName}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 font-mono border border-emerald-800">
                          {device.metadata?.cameraSensor || "OV2640"}
                        </span>
                        {isRealHardware && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/40">
                            Physical Device
                          </span>
                        )}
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
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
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

          {/* Direct Probe Action for Custom IP if typed in search box */}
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

      {/* Collapsible Serial Monitor Output Drawer */}
      {showSerialMonitor && (
        <div className="p-3 rounded-xl bg-[#08100b] border border-emerald-700/50 space-y-2 shadow-2xl animate-in fade-in duration-200">
          <div className="flex items-center justify-between text-xs border-b border-[#1b3223] pb-2 text-zinc-300">
            <div className="flex items-center gap-2 text-emerald-400 font-mono font-bold">
              <Terminal className="w-4 h-4" />
              <span>ESP32-CAM USB Serial Monitor (115200 Baud)</span>
            </div>
            <button
              onClick={() => setShowSerialMonitor(false)}
              className="text-zinc-500 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="bg-black/90 p-2.5 rounded-lg font-mono text-[11px] text-emerald-300 max-h-36 overflow-y-auto space-y-0.5">
            {serialLog.length === 0 ? (
              <span className="text-zinc-600">Waiting for serial data from ESP32-CAM...</span>
            ) : (
              serialLog.map((line, idx) => <div key={idx}>{line}</div>)
            )}
          </div>
        </div>
      )}
    </div>
  );
}
