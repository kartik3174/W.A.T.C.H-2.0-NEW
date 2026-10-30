import { AnalyticsService } from "@/lib/analytics-service";
import { SpeciesBarChart } from "@/components/charts/SpeciesBarChart";
import { Binary, ShieldCheck, Flame, Info } from "lucide-react";

export const revalidate = 0;

export default async function DetectionsPage() {
  const species = await AnalyticsService.getSpeciesDistribution();

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Binary className="w-5 h-5 text-cyan-400" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Wildlife Species Detections & AI Classifications
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Species inventory, detection frequency, and neural model confidence breakdown
          </p>
        </div>
      </div>

      {/* Main Bar Chart */}
      <SpeciesBarChart data={species} />

      {/* Detailed Species Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {species.map((sp) => (
          <div
            key={sp.species}
            className="p-4 rounded-xl border border-[#1b3223] bg-[#0f1d14] flex flex-col justify-between shadow-md"
          >
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-bold uppercase tracking-wider">
                  {sp.category}
                </span>
                <span className="text-xs font-mono font-bold text-white">
                  {(sp.avgConfidence * 100).toFixed(0)}% Avg Conf
                </span>
              </div>
              <h3 className="font-bold text-sm text-white">{sp.species}</h3>
            </div>

            <div className="mt-4 pt-3 border-t border-[#15271c] flex items-baseline justify-between">
              <span className="text-xs text-[#6b8575]">Confirmed Sightings:</span>
              <span className="text-xl font-extrabold text-emerald-400 font-mono">
                {sp.count}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
