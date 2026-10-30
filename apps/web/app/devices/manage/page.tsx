"use client";

import { useState, useEffect } from "react";
import { DeviceInfo } from "@watch/shared-types";
import { Cpu, RefreshCw, Edit2, Check, X, ShieldAlert, Wifi } from "lucide-react";
import { ConnectionStatusBadge } from "@/components/devices/ConnectionStatusBadge";
import { formatTimestamp } from "@/lib/utils";

export default function DeviceManagementPage() {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  const fetchDevices = async () => {
    try {
      const res = await fetch("/api/devices");
      if (res.ok) {
        const data = await res.json();
        setDevices(data.devices || []);
      }
    } catch {
      // Fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDevices();
  }, []);

  const handleStartEdit = (device: DeviceInfo) => {
    setEditingId(device.deviceId);
    setEditName(device.deviceName);
  };

  const handleSaveEdit = async (deviceId: string) => {
    if (!editName.trim()) return;
    try {
      const res = await fetch(`/api/devices/${deviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: editName.trim() }),
      });
      if (res.ok) {
        setEditingId(null);
        fetchDevices();
      }
    } catch {
      alert("Failed to save device name");
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-emerald-400" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Hardware Device Management
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Configure node identities, inspect firmware builds, and manage field parameters
          </p>
        </div>

        <button
          onClick={fetchDevices}
          className="px-3 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-xs text-[#9cb5a6] hover:text-white flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh List
        </button>
      </div>

      {/* Device Management Table */}
      <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] overflow-hidden shadow-lg">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#09110c] text-[#5f7d6a] font-mono uppercase text-[10px] border-b border-[#1b3223]">
              <tr>
                <th className="py-3 px-4">Device Name</th>
                <th className="py-3 px-4">Device ID</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">IP Address</th>
                <th className="py-3 px-4">Hardware Model</th>
                <th className="py-3 px-4">Firmware</th>
                <th className="py-3 px-4">Last Ping</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#15271c] font-mono text-xs">
              {devices.map((d) => (
                <tr key={d.deviceId} className="hover:bg-[#13251a] transition-colors">
                  <td className="py-3 px-4 text-white font-sans font-semibold">
                    {editingId === d.deviceId ? (
                      <div className="flex items-center gap-1.5 font-mono">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="px-2 py-0.5 rounded bg-[#09110c] border border-emerald-500 text-xs text-white"
                        />
                        <button
                          onClick={() => handleSaveEdit(d.deviceId)}
                          className="p-1 rounded bg-emerald-600 text-black hover:bg-emerald-500"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="p-1 rounded bg-[#182b20] text-zinc-400 hover:text-white"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <span>{d.deviceName}</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-emerald-400">{d.deviceId}</td>
                  <td className="py-3 px-4">
                    <ConnectionStatusBadge status={d.status} />
                  </td>
                  <td className="py-3 px-4 text-white">{d.ipAddress || "LAN DHCP"}</td>
                  <td className="py-3 px-4 text-[#9cb5a6]">{d.metadata.hardwareModel}</td>
                  <td className="py-3 px-4 text-[#769381]">{d.metadata.firmwareVersion}</td>
                  <td className="py-3 px-4 text-[#769381]">{formatTimestamp(d.lastSeen)}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      onClick={() => handleStartEdit(d)}
                      className="p-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-[#9cb5a6] hover:text-white"
                      title="Edit Device Name"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
