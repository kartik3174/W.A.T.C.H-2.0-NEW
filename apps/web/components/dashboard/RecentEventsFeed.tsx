"use client";

import Link from "next/link";
import { MotionEvent } from "@watch/shared-types";
import { Flame, ArrowRight, Eye, Thermometer, Binary } from "lucide-react";
import { formatTimeAgo } from "@/lib/utils";

interface RecentEventsFeedProps {
  events: MotionEvent[];
}

export function RecentEventsFeed({ events }: RecentEventsFeedProps) {
  if (!events || events.length === 0) {
    return (
      <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] p-8 text-center">
        <Flame className="w-8 h-8 text-[#253f2e] mx-auto mb-2" />
        <h4 className="text-xs font-semibold text-white mb-1">No Motion Events Recorded</h4>
        <p className="text-[11px] text-[#6b8575]">
          PIR motion events and snapshots will appear here as field sensors trigger.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#1b3223] bg-[#0f1d14] overflow-hidden shadow-lg">
      <div className="p-3.5 border-b border-[#1b3223] flex items-center justify-between bg-[#0c1710]">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-amber-400" />
          <h3 className="font-bold text-xs text-white">Recent Motion Captures</h3>
        </div>
        <Link
          href="/events"
          className="text-[11px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium"
        >
          View All ({events.length}) <ArrowRight className="w-3 h-3" />
        </Link>
      </div>

      <div className="divide-y divide-[#15271c]">
        {events.slice(0, 5).map((evt) => {
          const topDetection = evt.detections?.[0];

          return (
            <div
              key={evt.eventId}
              className="p-3 hover:bg-[#13251a] transition-colors flex items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-3">
                {/* Thumbnail Preview */}
                <div className="w-14 h-10 rounded-lg bg-[#09110c] border border-[#1b3223] overflow-hidden relative shrink-0">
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

                {/* Event Metadata */}
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white text-xs">{evt.deviceName}</span>
                    {topDetection && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold uppercase">
                        {topDetection.label} ({(topDetection.confidence * 100).toFixed(0)}%)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#5f7d6a] mt-0.5 font-mono">
                    <span>{formatTimeAgo(evt.timestamp)}</span>
                    {evt.temperatureAtCapture !== null && (
                      <span className="flex items-center gap-0.5 text-[#8ca896]">
                        <Thermometer className="w-3 h-3 text-emerald-400" />
                        {evt.temperatureAtCapture}°C
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* View Action */}
              <Link
                href={`/gallery?eventId=${evt.eventId}`}
                className="p-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-400 hover:text-emerald-200"
                title="View in Gallery"
              >
                <Eye className="w-3.5 h-3.5" />
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
