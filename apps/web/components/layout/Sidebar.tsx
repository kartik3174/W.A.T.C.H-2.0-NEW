"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Camera,
  Radio,
  Flame,
  Images,
  Thermometer,
  History,
  Binary,
  BarChart3,
  MapPin,
  Cpu,
  Settings,
  LogOut,
  UserCheck,
  Shield,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "OVERVIEW",
    items: [{ name: "Dashboard", href: "/dashboard", icon: LayoutDashboard }],
  },
  {
    title: "MONITORING",
    items: [
      { name: "Camera Devices", href: "/devices", icon: Camera },
      { name: "Live Monitoring", href: "/monitoring", icon: Radio },
      { name: "Motion Events", href: "/events", icon: Flame },
      { name: "Image Gallery", href: "/gallery", icon: Images },
    ],
  },
  {
    title: "ENVIRONMENT",
    items: [
      { name: "Temperature & Humidity", href: "/environment", icon: Thermometer },
      { name: "Environmental History", href: "/environment/history", icon: History },
    ],
  },
  {
    title: "ANALYTICS",
    items: [
      { name: "Wildlife Detections", href: "/analytics/detections", icon: Binary },
      { name: "Event Analytics", href: "/analytics", icon: BarChart3 },
      { name: "Camera Locations", href: "/analytics/locations", icon: MapPin },
    ],
  },
  {
    title: "SYSTEM",
    items: [
      { name: "Device Management", href: "/devices/manage", icon: Cpu },
      { name: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<{ displayName: string; role: string; email: string } | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);

  useEffect(() => {
    fetch("/api/auth/session")
      .then((res) => res.json())
      .then((data) => {
        if (data.authenticated && data.user) {
          setCurrentUser(data.user);
        } else {
          setCurrentUser(null);
        }
      })
      .catch(() => {
        setCurrentUser(null);
      })
      .finally(() => {
        setLoadingUser(false);
      });
  }, []);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setCurrentUser(null);
      window.location.href = "/login";
    } catch {
      window.location.href = "/login";
    }
  };

  return (
    <aside className="w-64 border-r border-[#1b3223] bg-[#0c1710] flex flex-col shrink-0 h-screen sticky top-0 overflow-y-auto">
      {/* Brand Header with Uploaded W.A.T.C.H Logo */}
      <div className="p-4 border-b border-[#1b3223] flex items-center gap-3">
        <div className="relative w-10 h-10 rounded-xl overflow-hidden border border-emerald-500/40 bg-[#051109] flex-shrink-0 shadow-md shadow-emerald-950/40">
          <Image
            src="/images/watch-logo.jpg"
            alt="W.A.T.C.H. Emblem"
            fill
            className="object-cover"
            priority
          />
        </div>
        <div className="overflow-hidden">
          <div className="font-bold tracking-wider text-sm text-white flex items-center gap-1.5">
            W.A.T.C.H.
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-400 font-mono border border-emerald-700/50">
              v2.0
            </span>
          </div>
          <p className="text-[11px] text-[#7d9b89] tracking-tight truncate">Wildlife AI Tracking Hub</p>
        </div>
      </div>

      {/* Nav List */}
      <nav className="flex-1 px-3 py-4 space-y-6">
        {NAV_SECTIONS.map((section) => (
          <div key={section.title} className="space-y-1">
            <h3 className="px-3 text-[10px] font-semibold tracking-wider text-[#5f7d6a] uppercase">
              {section.title}
            </h3>
            <div className="space-y-0.5 pt-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium transition-colors",
                      isActive
                        ? "bg-[#162a1d] text-emerald-300 font-semibold border-l-2 border-emerald-500"
                        : "text-[#9cb5a6] hover:bg-[#122217] hover:text-white"
                    )}
                  >
                    <Icon className={cn("w-4 h-4", isActive ? "text-emerald-400" : "text-[#769381]")} />
                    <span>{item.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User Session & Logout Panel */}
      <div className="p-3 border-t border-[#1b3223] bg-[#08120c]/90">
        {currentUser ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span className="text-xs font-semibold text-white truncate block">
                  {currentUser.displayName}
                </span>
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="text-[10px] text-emerald-400 font-mono uppercase bg-emerald-950/60 px-1.5 py-0.2 rounded border border-emerald-800/40">
                  {currentUser.role}
                </span>
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : loadingUser ? (
          <div className="flex items-center gap-2 text-[11px] text-[#6b8575] py-1">
            <div className="w-2 h-2 rounded-full bg-emerald-500/50 animate-ping" />
            <span className="font-mono text-[10px] text-zinc-500">Checking credentials...</span>
          </div>
        ) : (
          <div className="flex items-center justify-between text-[11px] text-[#6b8575]">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Conservation Console
            </span>
            <button
              onClick={() => { window.location.href = "/login"; }}
              className="text-[10px] text-emerald-400 hover:underline cursor-pointer"
            >
              Sign In
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
