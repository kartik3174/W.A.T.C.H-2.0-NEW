import { DeviceStatus } from "@watch/shared-types";
import { cn } from "@/lib/utils";

interface ConnectionStatusBadgeProps {
  status: DeviceStatus;
  showDot?: boolean;
}

export function ConnectionStatusBadge({ status, showDot = true }: ConnectionStatusBadgeProps) {
  const getStyles = () => {
    switch (status) {
      case "online":
        return {
          bg: "bg-emerald-950/70 border-emerald-700/50 text-emerald-400",
          dot: "bg-emerald-400 animate-pulse",
          label: "Online",
        };
      case "offline":
        return {
          bg: "bg-zinc-900 border-zinc-700 text-zinc-400",
          dot: "bg-zinc-500",
          label: "Offline",
        };
      case "connecting":
      case "reconnecting":
        return {
          bg: "bg-amber-950/70 border-amber-700/50 text-amber-400",
          dot: "bg-amber-400 animate-ping",
          label: status === "reconnecting" ? "Reconnecting" : "Connecting",
        };
      case "error":
        return {
          bg: "bg-rose-950/70 border-rose-700/50 text-rose-400",
          dot: "bg-rose-500",
          label: "Error",
        };
      default:
        return {
          bg: "bg-zinc-900 border-zinc-800 text-zinc-500",
          dot: "bg-zinc-600",
          label: "Unconfigured",
        };
    }
  };

  const style = getStyles();

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase border",
        style.bg
      )}
    >
      {showDot && <span className={cn("w-1.5 h-1.5 rounded-full", style.dot)} />}
      <span>{style.label}</span>
    </span>
  );
}
