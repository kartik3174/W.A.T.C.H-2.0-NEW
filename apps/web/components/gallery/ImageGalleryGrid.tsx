"use client";

import { useState, useEffect } from "react";
import {
  LayoutGrid,
  List,
  Search,
  Filter,
  Thermometer,
  Clock,
  Eye,
  Camera,
  Layers,
} from "lucide-react";
import { MotionEvent } from "@watch/shared-types";
import { EventDetailModal } from "../events/EventDetailModal";
import { formatTimeAgo, formatTimestamp } from "@/lib/utils";

interface ImageGalleryGridProps {
  events: MotionEvent[];
  devices: Array<{ deviceId: string; deviceName: string }>;
}

export function ImageGalleryGrid({ events, devices }: ImageGalleryGridProps) {
  const [liveEvents, setLiveEvents] = useState<MotionEvent[]>(events);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDevice, setSelectedDevice] = useState<string>("all");
  const [wildlifeOnly, setWildlifeOnly] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<MotionEvent | null>(null);

  useEffect(() => {
    setLiveEvents(events);
  }, [events]);

  useEffect(() => {
    let active = true;
    const isHwOnly =
      typeof window !== "undefined" ? localStorage.getItem("watch_hardware_only") !== "false" : true;
    const url = isHwOnly ? "/api/events?limit=200&demo=false" : "/api/events?limit=200";
    fetch(url, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.events && Array.isArray(data.events)) {
          setLiveEvents(data.events);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Filter events
  const filteredEvents = liveEvents.filter((evt) => {
    if (selectedDevice !== "all" && evt.deviceId !== selectedDevice) {
      return false;
    }
    if (wildlifeOnly && (!evt.detections || evt.detections.length === 0)) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchId = evt.eventId.toLowerCase().includes(q);
      const matchDevice = evt.deviceName.toLowerCase().includes(q);
      const matchSpecies = evt.detections?.some((d) => d.label.toLowerCase().includes(q));
      if (!matchId && !matchDevice && !matchSpecies) return false;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Filter and View Controls Bar */}
      <div className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[280px]">
          {/* Search Input */}
          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#5f7d6a]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search species, device, or ID..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Device Filter Dropdown */}
          <select
            value={selectedDevice}
            onChange={(e) => setSelectedDevice(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#09110c] border border-[#1b3223] text-xs text-[#9cb5a6] focus:outline-none focus:border-emerald-500"
          >
            <option value="all">All Field Cameras</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.deviceName}
              </option>
            ))}
          </select>

          {/* Wildlife Only Checkbox */}
          <label className="flex items-center gap-2 text-xs text-[#9cb5a6] cursor-pointer">
            <input
              type="checkbox"
              checked={wildlifeOnly}
              onChange={(e) => setWildlifeOnly(e.target.checked)}
              className="rounded bg-[#09110c] border-[#1b3223] text-emerald-500 focus:ring-0 focus:ring-offset-0"
            />
            <span>Wildlife Sightings Only</span>
          </label>
        </div>

        {/* View Switcher */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#09110c] border border-[#1b3223]">
          <button
            onClick={() => setViewMode("grid")}
            className={`p-1.5 rounded ${
              viewMode === "grid"
                ? "bg-[#162a1d] text-emerald-400 font-semibold"
                : "text-zinc-500 hover:text-white"
            }`}
            title="Grid View"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode("list")}
            className={`p-1.5 rounded ${
              viewMode === "list"
                ? "bg-[#162a1d] text-emerald-400 font-semibold"
                : "text-zinc-500 hover:text-white"
            }`}
            title="List View"
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Empty State */}
      {filteredEvents.length === 0 ? (
        <div className="p-12 text-center rounded-xl border border-[#1b3223] bg-[#0f1d14]">
          <Camera className="w-10 h-10 text-[#253f2e] mx-auto mb-3" />
          <h4 className="text-sm font-semibold text-white mb-1">No Captures Match Criteria</h4>
          <p className="text-xs text-[#6b8575]">
            Try adjusting your search query, device selector, or filter toggles.
          </p>
        </div>
      ) : viewMode === "grid" ? (
        /* Grid View Layout */
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {filteredEvents.map((evt) => {
            const topDet = evt.detections?.[0];

            return (
              <div
                key={evt.eventId}
                onClick={() => setSelectedEvent(evt)}
                className="group rounded-xl border border-[#1b3223] bg-[#0f1d14] overflow-hidden hover:border-emerald-600/50 transition-all cursor-pointer shadow-lg flex flex-col justify-between"
              >
                {/* Image Frame */}
                <div className="relative aspect-[4/3] bg-black overflow-hidden">
                  {evt.thumbnailUrl || evt.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={evt.thumbnailUrl || evt.imageUrl}
                      alt={evt.eventId}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#425d4c]">
                      PIR Trigger
                    </div>
                  )}

                  {/* Species Tag */}
                  {topDet && (
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 backdrop-blur-sm border border-emerald-500/40 text-[10px] font-bold text-emerald-300 uppercase tracking-wider font-mono">
                      {topDet.label} ({(topDet.confidence * 100).toFixed(0)}%)
                    </div>
                  )}

                  {/* Hover Overlay */}
                  <div className="absolute inset-0 bg-emerald-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="p-2 rounded-full bg-black/80 text-emerald-400">
                      <Eye className="w-4 h-4" />
                    </span>
                  </div>
                </div>

                {/* Event Summary Details */}
                <div className="p-3 text-xs">
                  <div className="font-semibold text-white truncate">{evt.deviceName}</div>
                  <div className="flex items-center justify-between text-[11px] text-[#5f7d6a] mt-1 font-mono">
                    <span>{formatTimeAgo(evt.timestamp)}</span>
                    {evt.temperatureAtCapture !== null && (
                      <span className="text-emerald-400 font-medium">
                        {evt.temperatureAtCapture}°C
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List View Layout */
        <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] overflow-hidden shadow-lg divide-y divide-[#15271c]">
          {filteredEvents.map((evt) => {
            const topDet = evt.detections?.[0];

            return (
              <div
                key={evt.eventId}
                onClick={() => setSelectedEvent(evt)}
                className="p-3 hover:bg-[#13251a] transition-colors flex items-center justify-between gap-4 cursor-pointer text-xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-16 h-12 rounded bg-black overflow-hidden border border-[#1b3223] shrink-0">
                    {evt.thumbnailUrl || evt.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={evt.thumbnailUrl || evt.imageUrl}
                        alt={evt.eventId}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] text-[#425d4c]">
                        PIR
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white">{evt.deviceName}</span>
                      {topDet && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold uppercase">
                          {topDet.label} ({(topDet.confidence * 100).toFixed(0)}%)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#5f7d6a] font-mono mt-0.5">{evt.eventId}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs text-[#9cb5a6]">
                  {evt.temperatureAtCapture !== null && (
                    <span className="hidden sm:flex items-center gap-1 text-emerald-400 font-mono">
                      <Thermometer className="w-3.5 h-3.5" />
                      {evt.temperatureAtCapture}°C
                    </span>
                  )}
                  <span className="text-[11px] text-[#6b8575] font-mono">
                    {formatTimestamp(evt.timestamp)}
                  </span>
                  <Eye className="w-4 h-4 text-emerald-400" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox / Detail Modal */}
      <EventDetailModal
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
      />
    </div>
  );
}
