import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { DemoBanner } from "@/components/layout/DemoBanner";
import { isDemoMode } from "@/lib/device-service";

export const metadata: Metadata = {
  title: "W.A.T.C.H. - Wildlife AI Tracking & Conservation Hub",
  description:
    "An IoT-based wildlife monitoring and conservation platform integrated with AI-Thinker ESP32-CAM, PIR motion sensing, DHT11 telemetry, and YOLO AI classification.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isDemo = isDemoMode();

  return (
    <html lang="en" className="dark">
      <body className="bg-[#09110c] text-[#f1f5f3] min-h-screen flex antialiased">
        {/* Persistent Side Navigation */}
        <Sidebar />

        {/* Primary Viewport Area */}
        <div className="flex-1 flex flex-col min-w-0">
          <TopNav isDemo={isDemo} />
          <DemoBanner isDemo={isDemo} />
          <main className="flex-1 p-6 overflow-y-auto">{children}</main>
        </div>
      </body>
    </html>
  );
}
