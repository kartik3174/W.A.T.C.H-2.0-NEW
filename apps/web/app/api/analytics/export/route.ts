import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth-service";
import { SensorService } from "@/lib/sensor-service";
import { sanitizeIdentifier } from "@/lib/storage-service";

export const dynamic = "force-dynamic";

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes spreadsheet formula
 * injection prefixes (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(request: NextRequest) {
  try {
    const auth = requireRole(request, ["administrator", "operator", "viewer"]);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden", message: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const rawDeviceId = searchParams.get("deviceId");
    let deviceId: string | undefined;
    if (rawDeviceId && rawDeviceId.trim() !== "") {
      try {
        deviceId = sanitizeIdentifier(rawDeviceId);
      } catch {
        return NextResponse.json({ error: "InvalidDeviceId", message: "Invalid deviceId format" }, { status: 400 });
      }
    }

    const parsedLimit = parseInt(searchParams.get("limit") || "500", 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 2000) : 500;

    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const fromMs = fromParam ? Date.parse(fromParam) : NaN;
    const toMs = toParam ? Date.parse(toParam) : NaN;

    let history = await SensorService.getHistory(limit, { deviceId });

    if (Number.isFinite(fromMs)) {
      history = history.filter((pt) => Date.parse(pt.timestamp) >= fromMs);
    }
    if (Number.isFinite(toMs)) {
      history = history.filter((pt) => Date.parse(pt.timestamp) <= toMs);
    }

    const header = ["timestamp", "deviceId", "temperature_c", "humidity_percent"].join(",");
    const rows = history.map((pt) =>
      [
        escapeCsvCell(pt.timestamp),
        escapeCsvCell(pt.deviceId),
        escapeCsvCell(pt.temperature),
        escapeCsvCell(pt.humidity),
      ].join(",")
    );

    const csvContent = [header, ...rows].join("\r\n");

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="watch-telemetry${deviceId ? `-${deviceId}` : ""}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[API /analytics/export] Error:", error);
    return NextResponse.json({ error: "Failed to export telemetry CSV" }, { status: 500 });
  }
}

