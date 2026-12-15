import { EventService } from "@/lib/event-service";
import { DeviceService } from "@/lib/device-service";
import { ImageGalleryGrid } from "@/components/gallery/ImageGalleryGrid";
import { Images } from "lucide-react";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function GalleryPage() {
  const events = await EventService.getEvents({ limit: 200 });
  const devices = await DeviceService.getAllDevices();

  const deviceOptions = devices.map((d) => ({
    deviceId: d.deviceId,
    deviceName: d.deviceName,
  }));

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1b3223] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Images className="w-5 h-5 text-emerald-400" />
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Wildlife Image Gallery & Capture Vault
            </h1>
          </div>
          <p className="text-xs text-[#769381] mt-0.5">
            Browse motion captures with AI bounding boxes, species tags, and environmental telemetry
          </p>
        </div>
      </div>

      <ImageGalleryGrid events={events} devices={deviceOptions} />
    </div>
  );
}
