import { DeviceService } from "@/lib/device-service";
import { MapPin, Radio, Compass, Navigation } from "lucide-react";
import Link from "next/link";

export const revalidate = 0;

export default async function CameraLocationsPage() {
  const devices = await DeviceService.getAllDevices();

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <MapPin className="w-5 h-5 text-emerald-400" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Camera Deployment Locations & Field Sectors
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Geographic coordinates, conservation sectors, and spatial distribution of IoT camera nodes
          </p>
        </div>
      </div>

      {/* Deployment Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {devices.map((d) => {
          const loc = d.metadata.location || {
            latitude: 45.3821,
            longitude: -121.7103,
            zoneName: "Sector Alpha - Standard Deployment",
          };

          return (
            <div
              key={d.deviceId}
              className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] flex flex-col justify-between shadow-lg"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase border ${
                      d.status === "online"
                        ? "bg-emerald-950 text-emerald-400 border-emerald-800"
                        : "bg-zinc-900 text-zinc-500 border-zinc-800"
                    }`}
                  >
                    {d.status}
                  </span>
                  <span className="text-[11px] font-mono text-[#5f7d6a]">{d.deviceId}</span>
                </div>

                <h3 className="font-bold text-sm text-white mb-1">{d.deviceName}</h3>
                <p className="text-xs text-emerald-400 font-medium mb-3">{loc.zoneName}</p>

                <div className="p-3 rounded-lg bg-[#09110c] border border-[#15271c] font-mono text-xs space-y-1.5 mb-3">
                  <div className="flex items-center justify-between text-[#8ca896]">
                    <span>Latitude:</span>
                    <span className="text-white">{loc.latitude}° N</span>
                  </div>
                  <div className="flex items-center justify-between text-[#8ca896]">
                    <span>Longitude:</span>
                    <span className="text-white">{loc.longitude}° W</span>
                  </div>
                  <div className="flex items-center justify-between text-[#8ca896]">
                    <span>Local IP:</span>
                    <span className="text-emerald-400">{d.ipAddress || "LAN DHCP"}</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#15271c] flex items-center justify-between">
                <span className="text-[11px] text-[#5f7d6a]">
                  Sensor: {d.metadata.cameraSensor}
                </span>
                <Link
                  href={`/monitoring?deviceId=${d.deviceId}`}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs transition-colors"
                >
                  View Stream
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
