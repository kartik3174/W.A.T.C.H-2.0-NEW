import { NextResponse } from "next/server";
import { isFirebaseConfigured } from "@/lib/firebase/admin";
import { isDemoMode } from "@/lib/device-service";

export async function GET() {
  return NextResponse.json({
    status: "healthy",
    service: "W.A.T.C.H Wildlife Hub Backend",
    version: "1.0.0",
    mode: isDemoMode() ? "demo" : "hardware",
    firebaseConnected: isFirebaseConfigured(),
    timestamp: new Date().toISOString(),
  });
}
