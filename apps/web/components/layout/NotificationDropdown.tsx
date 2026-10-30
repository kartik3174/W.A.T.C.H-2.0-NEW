"use client";

import { useState, useEffect } from "react";
import { Bell, Check, Flame, AlertTriangle, ShieldCheck, Info } from "lucide-react";
import { AlertItem } from "@watch/shared-types";
import { formatTimeAgo } from "@/lib/utils";

export function NotificationDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchAlerts = async () => {
    try {
      const res = await fetch("/api/alerts?limit=10");
      if (res.ok) {
        const data = await res.json();
        setAlerts(data.alerts || []);
        setUnreadCount(data.unreadCount || 0);
      }
    } catch {
      // Ignore network errors in dropdown polling
    }
  };

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 15000);
    return () => clearInterval(interval);
  }, []);

  const markAsRead = async (alertId: string) => {
    try {
      await fetch("/api/alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId }),
      });
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, read: true } : a))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // Ignore
    }
  };

  const getAlertIcon = (type: string) => {
    switch (type) {
      case "wildlife_detected":
        return <Flame className="w-3.5 h-3.5 text-amber-400" />;
      case "device_offline":
      case "temp_high":
      case "temp_low":
        return <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />;
      default:
        return <Info className="w-3.5 h-3.5 text-emerald-400" />;
    }
  };

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 rounded-lg bg-[#111f16] border border-[#1b3223] hover:bg-[#182d20] transition-colors text-[#9cb5a6] hover:text-white"
        aria-label="Open notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 text-[10px] font-bold text-black flex items-center justify-center">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-[#0e1a12] border border-[#1b3223] shadow-2xl z-50 overflow-hidden">
          <div className="p-3 border-b border-[#1b3223] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-xs text-white">System Notifications</span>
              {unreadCount > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 border border-emerald-800">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="text-[11px] text-[#6b8575] hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#15271c]">
            {alerts.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6b8575]">
                <ShieldCheck className="w-8 h-8 mx-auto mb-2 text-[#2c4735]" />
                All systems normal. No active alerts.
              </div>
            ) : (
              alerts.map((alert) => (
                <div
                  key={alert.id}
                  onClick={() => !alert.read && markAsRead(alert.id)}
                  className={`p-3 text-xs cursor-pointer hover:bg-[#14261b] transition-colors ${
                    !alert.read ? "bg-[#122217]" : "opacity-75"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="p-1 rounded bg-[#1a3324] mt-0.5">
                      {getAlertIcon(alert.type)}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white text-[11px]">
                          {alert.title}
                        </span>
                        <span className="text-[10px] text-[#5f7d6a]">
                          {formatTimeAgo(alert.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9cb5a6] mt-0.5 line-clamp-2">
                        {alert.message}
                      </p>
                      {alert.deviceName && (
                        <span className="inline-block mt-1 text-[10px] px-1.5 py-0.2 rounded bg-[#0a130d] text-[#6b8575] font-mono">
                          {alert.deviceName}
                        </span>
                      )}
                    </div>
                    {!alert.read && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 mt-1" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
