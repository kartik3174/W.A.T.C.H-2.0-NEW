"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  Play,
  Square,
  RefreshCw,
  Camera,
  Maximize2,
  AlertCircle,
  Volume2,
  VolumeX,
  Scan,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  User,
  PawPrint,
  Bell,
  BellOff,
  AlertTriangle,
  Download,
  X,
} from "lucide-react";
import { DeviceInfo, DetectedWildlife } from "@watch/shared-types";

interface LiveStreamViewerProps {
  device: DeviceInfo;
  streamUrlOverride?: string;
  onSnapshotCaptured?: (snapshotUrl: string) => void;
}

type StreamState = "disconnected" | "connecting" | "streaming" | "error" | "reconnecting";

interface ActiveDetection extends DetectedWildlife {
  announcement?: string;
  detectedAt?: string;
}

interface CapturedIntruder {
  imageUrl: string;
  label: string;
  category: string;
  confidence: number;
  timestamp: string;
  box?: { x1: number; y1: number; x2: number; y2: number };
}

// =========================================================================
// Real-Time Web Audio Buzzer Alarm Synthesizer
// Generates loud, piercing industrial piezo buzzer sound pulses
// =========================================================================
class BuzzerAlarmAudio {
  private ctx: AudioContext | null = null;
  private interval: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;

  private getContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => { });
    }
    return this.ctx;
  }

  start() {
    const ctx = this.getContext();
    if (!ctx || this.isRunning) return;
    this.isRunning = true;

    const playBeep = () => {
      if (!this.isRunning || !this.ctx) return;
      try {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        // Piercing square/sawtooth alarm tone (alternating 880Hz -> 620Hz)
        osc.type = "sawtooth";
        const now = this.ctx.currentTime;
        osc.frequency.setValueAtTime(860, now);
        osc.frequency.exponentialRampToValueAtTime(540, now + 0.16);

        // Volume ramp
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.16);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.17);
      } catch {
        // Audio policy restricted
      }
    };

    playBeep();
    this.interval = setInterval(playBeep, 220); // 4.5 rapid alarm pulses per second
  }

  stop() {
    this.isRunning = false;
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  active(): boolean {
    return this.isRunning;
  }
}

const buzzerSynth = new BuzzerAlarmAudio();

export function LiveStreamViewer({
  device,
  streamUrlOverride,
  onSnapshotCaptured,
}: LiveStreamViewerProps) {
  const [streamState, setStreamState] = useState<StreamState>("disconnected");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastConnected, setLastConnected] = useState<string | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [streamKey, setStreamKey] = useState<number>(Date.now());

  // AI Camera Detection & Buzzer Alarm States
  const [aiEnabled, setAiEnabled] = useState(true);
  const [buzzerEnabled, setBuzzerEnabled] = useState(true);
  const [isBuzzerSounding, setIsBuzzerSounding] = useState(false);
  const [audioAnnounce, setAudioAnnounce] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [useUsbPreview, setUseUsbPreview] = useState(false);
  const [usbPreviewTick, setUsbPreviewTick] = useState(0);

  useEffect(() => {
    if (!useUsbPreview) return;
    const t = setInterval(() => {
      setUsbPreviewTick((n) => n + 1);
    }, 350);
    return () => clearInterval(t);
  }, [useUsbPreview]);
  const [latestAnnouncement, setLatestAnnouncement] = useState<string | null>(null);
  const [activeDetections, setActiveDetections] = useState<ActiveDetection[]>([]);
  const [detectionHistory, setDetectionHistory] = useState<ActiveDetection[]>([]);
  const [showSimulateDrawer, setShowSimulateDrawer] = useState(false);

  // Captured Intruder Evidence State
  const [capturedIntruder, setCapturedIntruder] = useState<CapturedIntruder | null>(null);
  const [isCapturingIntruder, setIsCapturingIntruder] = useState(false);

  const streamContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const lastAnnounceRef = useRef<string>("");
  const detectionTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Stream connection transport mode
  // "direct": Port 81 direct TCP stream (lowest latency)
  // "proxy": Next.js backend proxy to Port 81 (bypasses browser CORS & direct LAN port blocks)
  // "snapshot": Port 80 single-frame capture proxy (works even if Port 81 stream server is uncompiled)
  type StreamTransportMode = "direct" | "proxy" | "snapshot";
  const [streamMode, setStreamMode] = useState<StreamTransportMode>("proxy");

  const configuredStreamUrl =
    streamUrlOverride ||
    device.streamUrl ||
    (device.ipAddress ? `http://${device.ipAddress}:81/stream` : null);

  const baseStreamUrl = (() => {
    if (!configuredStreamUrl) return null;

    try {
      const url = new URL(configuredStreamUrl);
      url.port = "81";
      url.pathname = "/stream";
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch {
      // A relative or otherwise custom URL cannot be safely rewritten.
      return configuredStreamUrl;
    }
  })();

  const proxyStreamUrl = device.ipAddress
    ? `/api/camera/stream?ip=${encodeURIComponent(device.ipAddress)}&port=81`
    : null;

  const snapshotProxyUrl = device.ipAddress
    ? `/api/camera/snapshot?ip=${encodeURIComponent(device.ipAddress)}`
    : null;

  const activeStreamUrl =
    streamMode === "snapshot" && snapshotProxyUrl
      ? snapshotProxyUrl
      : streamMode === "proxy" && proxyStreamUrl
        ? proxyStreamUrl
        : baseStreamUrl;

  // Start hardware & web audio buzzer alarm
  const activateBuzzer = useCallback(() => {
    if (!buzzerEnabled) return;
    setIsBuzzerSounding(true);
    buzzerSynth.start();

    // Optionally ping ESP32-CAM local hardware buzzer endpoint if reachable
    if (device.ipAddress) {
      fetch(`http://${device.ipAddress}/buzzer/on`, { mode: "no-cors" }).catch(() => { });
    }
  }, [buzzerEnabled, device.ipAddress]);

  // Turn off hardware & web audio buzzer alarm
  const deactivateBuzzer = useCallback(() => {
    setIsBuzzerSounding(false);
    buzzerSynth.stop();

    // Optionally ping ESP32-CAM local hardware buzzer endpoint to stop
    if (device.ipAddress) {
      fetch(`http://${device.ipAddress}/buzzer/off`, { mode: "no-cors" }).catch(() => { });
    }
  }, [device.ipAddress]);

  // Clean up audio and pending timers when the viewer unmounts.
  useEffect(() => {
    return () => {
      buzzerSynth.stop();
      if (detectionTimeoutRef.current) {
        clearTimeout(detectionTimeoutRef.current);
      }
    };
  }, []);

  // Revoke temporary blob URLs when evidence changes or the viewer unmounts.
  useEffect(() => {
    const imageUrl = capturedIntruder?.imageUrl;
    return () => {
      if (imageUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(imageUrl);
      }
    };
  }, [capturedIntruder?.imageUrl]);

  // Web Speech Synthesis Audio Alert
  const speakAnnouncement = useCallback(
    (text: string) => {
      if (!audioAnnounce || typeof window === "undefined" || !("speechSynthesis" in window)) {
        return;
      }

      if (lastAnnounceRef.current === text) return;
      lastAnnounceRef.current = text;
      setTimeout(() => {
        lastAnnounceRef.current = "";
      }, 6000);

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Audio policy restricted
      }
    },
    [audioAnnounce]
  );

  // Draw Bounding Boxes on Overlay Canvas
  const drawDetections = useCallback((detections: ActiveDetection[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (detections.length === 0) return;

    const cw = canvas.width;
    const ch = canvas.height;

    for (const d of detections) {
      const box = d.box || { x1: 0.25, y1: 0.2, x2: 0.75, y2: 0.85 };
      const x = box.x1 * cw;
      const y = box.y1 * ch;
      const w = (box.x2 - box.x1) * cw;
      const h = (box.y2 - box.y1) * ch;

      const isHuman = d.category === "human" || d.label === "Man" || d.label === "Woman";
      const strokeColor = isHuman ? "#a855f7" : "#10b981";
      const fillColor = isHuman ? "rgba(168, 85, 247, 0.15)" : "rgba(16, 185, 129, 0.15)";
      const badgeBg = isHuman ? "#7e22ce" : "#047857";

      // Bounding Box Rectangle
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 3;
      ctx.fillStyle = fillColor;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);

      // Label Tag
      const labelText = `${isHuman ? "👤" : "🐾"} ${d.label} ${(d.confidence * 100).toFixed(0)}%`;
      ctx.font = "bold 13px monospace";
      const textMetrics = ctx.measureText(labelText);
      const tagWidth = textMetrics.width + 16;
      const tagHeight = 24;

      ctx.fillStyle = badgeBg;
      ctx.fillRect(x, Math.max(0, y - tagHeight), tagWidth, tagHeight);

      ctx.fillStyle = "#ffffff";
      ctx.fillText(labelText, x + 8, Math.max(16, y - 7));
    }
  }, []);

  // Capture intruder image snapshot and immediately turn off the buzzer
  const captureIntruderSnapshot = useCallback(
    async (detection: ActiveDetection) => {
      setIsCapturingIntruder(true);
      let snapshotUrl = "";

      try {
        // Attempt 1: Fetch fresh high-resolution image directly from ESP32-CAM /capture endpoint
        if (device.ipAddress) {
          try {
            const res = await fetch(`http://${device.ipAddress}/capture`, { mode: "cors" });
            if (res.ok) {
              const blob = await res.blob();
              snapshotUrl = URL.createObjectURL(blob);
            }
          } catch {
            // Ignore direct IP CORS restrictions
          }
        }

        // Attempt 2: Grab crisp frame from live video/canvas if direct capture unavailable
        if (!snapshotUrl && imgRef.current && imgRef.current.complete) {
          const c = document.createElement("canvas");
          c.width = imgRef.current.naturalWidth || 640;
          c.height = imgRef.current.naturalHeight || 480;
          const ctx = c.getContext("2d");
          if (ctx) {
            try {
              ctx.drawImage(imgRef.current, 0, 0);
              snapshotUrl = c.toDataURL("image/jpeg", 0.9);
            } catch {
              // Tainted canvas
            }
          }
        }

        // Deactivate buzzer immediately upon snapshot attempt completion
        deactivateBuzzer();

        if (snapshotUrl) {
          const evidence: CapturedIntruder = {
            imageUrl: snapshotUrl,
            label: detection.label,
            category: detection.category || "wildlife",
            confidence: detection.confidence,
            timestamp: new Date().toLocaleTimeString(),
            box: detection.box,
          };

          setCapturedIntruder(evidence);
          onSnapshotCaptured?.(snapshotUrl);
          setLatestAnnouncement(`✅ ${detection.label} image captured — Buzzer silenced`);
        } else {
          setLatestAnnouncement(`✅ ${detection.label} detected — Buzzer silenced`);
        }
      } catch (err) {
        console.warn("[IntruderCapture] Failed to grab snapshot:", err);
        deactivateBuzzer(); // Always silence buzzer on completion
      } finally {
        setIsCapturingIntruder(false);
      }
    },
    [device.ipAddress, deactivateBuzzer, onSnapshotCaptured]
  );

  // Trigger AI Detection on camera frame or simulated passage
  const triggerAiDetection = useCallback(
    async (simulateClass?: string) => {
      setIsAnalyzing(true);
      try {
        const payload: Record<string, string> = {
          deviceId: device.deviceId,
        };

        if (simulateClass) {
          payload.simulatePassage = simulateClass;
        } else {
          // Attempt 1: Fetch real JPEG frame from camera /capture endpoint
          if (device.ipAddress) {
            try {
              const capRes = await fetch(`http://${device.ipAddress}/capture`, { mode: "cors" });
              if (capRes.ok) {
                const blob = await capRes.blob();
                const buffer = await blob.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                let binary = "";
                for (let i = 0; i < bytes.byteLength; i++) {
                  binary += String.fromCharCode(bytes[i]);
                }
                payload.imageBase64 = btoa(binary);
              }
            } catch {
              // Direct capture unreachable
            }
          }

          // Attempt 2: Grab crisp frame from canvas if stream is rendering
          if (!payload.imageBase64 && imgRef.current && imgRef.current.complete) {
            const hiddenCanvas = document.createElement("canvas");
            hiddenCanvas.width = imgRef.current.naturalWidth || 640;
            hiddenCanvas.height = imgRef.current.naturalHeight || 480;
            const hCtx = hiddenCanvas.getContext("2d");
            if (hCtx) {
              try {
                hCtx.drawImage(imgRef.current, 0, 0);
                const dataUrl = hiddenCanvas.toDataURL("image/jpeg", 0.75);
                payload.imageBase64 = dataUrl.split(",")[1];
              } catch {
                // Tainted canvas
              }
            }
          }

          // If no real frame could be obtained, do NOT fabricate simulated detections
          if (!payload.imageBase64) {
            return;
          }
        }

        const res = await fetch("/api/ai/detect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          const data = await res.json();
          const found: ActiveDetection[] = (data.detections || []).map((item: ActiveDetection) => ({
            ...item,
            detectedAt: new Date().toLocaleTimeString(),
          }));

          setActiveDetections(found);
          drawDetections(found);

          if (found.length > 0) {
            const topSubject = found[0];
            const announcement = data.announcement || `${topSubject.label} detected in camera`;
            setLatestAnnouncement(announcement);
            speakAnnouncement(announcement);

            // 1. SOUND BUZZER: Intruder detected!
            activateBuzzer();

            // 2. CAPTURE INTRUDER IMAGE & TURN OFF BUZZER UPON CAPTURE
            setTimeout(() => {
              captureIntruderSnapshot(topSubject);
            }, 400);

            // Add to detection history
            setDetectionHistory((prev) => [topSubject, ...prev.slice(0, 7)]);

            // Clear box after 6 seconds of inactivity
            if (detectionTimeoutRef.current) clearTimeout(detectionTimeoutRef.current);
            detectionTimeoutRef.current = setTimeout(() => {
              setActiveDetections([]);
              drawDetections([]);
            }, 6000);
          }
        }
      } catch (err) {
        console.warn("[LiveStreamViewer] Detection error:", err);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [device.deviceId, device.ipAddress, drawDetections, speakAnnouncement, activateBuzzer, captureIntruderSnapshot]
  );

  // Periodic AI Detection Loop when Streaming
  useEffect(() => {
    if (streamState !== "streaming" || !aiEnabled) {
      setActiveDetections([]);
      drawDetections([]);
      deactivateBuzzer();
      return;
    }

    const interval = setInterval(() => {
      if (!isBuzzerSounding) {
        triggerAiDetection();
      }
    }, 4500);

    return () => clearInterval(interval);
  }, [streamState, aiEnabled, isBuzzerSounding, triggerAiDetection, drawDetections, deactivateBuzzer]);

  // Adjust canvas size to match video viewport
  useEffect(() => {
    const updateCanvasSize = () => {
      if (canvasRef.current && imgRef.current) {
        canvasRef.current.width = imgRef.current.clientWidth || 640;
        canvasRef.current.height = imgRef.current.clientHeight || 480;
        drawDetections(activeDetections);
      }
    };

    window.addEventListener("resize", updateCanvasSize);
    updateCanvasSize();
    return () => window.removeEventListener("resize", updateCanvasSize);
  }, [activeDetections, drawDetections]);

  const handleConnect = () => {
    if (!baseStreamUrl) {
      setErrorMessage("No valid stream URL or IP address configured for this device.");
      setStreamState("error");
      return;
    }

    setErrorMessage(null);
    setStreamState("connecting");
    setStreamKey(Date.now());
  };

  const handleDisconnect = () => {
    setStreamState("disconnected");
    setErrorMessage(null);
    setActiveDetections([]);
    drawDetections([]);
    if (detectionTimeoutRef.current) {
      clearTimeout(detectionTimeoutRef.current);
      detectionTimeoutRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    deactivateBuzzer();
  };

  const handleReconnect = () => {
    setStreamState("reconnecting");
    setErrorMessage(null);
    setActiveDetections([]);
    drawDetections([]);
    if (detectionTimeoutRef.current) {
      clearTimeout(detectionTimeoutRef.current);
      detectionTimeoutRef.current = null;
    }
    // If stuck in snapshot mode from previous manual selection, reset to proxy mode for fresh live stream
    if (streamMode === "snapshot") {
      setStreamMode("proxy");
    }
    setStreamKey(Date.now());
    deactivateBuzzer();
    setTimeout(() => {
      setStreamState("connecting");
    }, 300);
  };

  const handleStreamLoaded = () => {
    setStreamState("streaming");
    setLastConnected(new Date().toISOString());
    setErrorMessage(null);
    if (aiEnabled) {
      setTimeout(() => triggerAiDetection(), 1000);
    }
  };

  const handleStreamError = useCallback(() => {
    if (streamMode === "direct" && proxyStreamUrl) {
      console.warn("[LiveStreamViewer] Direct stream connection failed. Trying backend stream proxy...");
      setStreamMode("proxy");
      setStreamState("connecting");
      setStreamKey(Date.now());
      return;
    }
    setStreamState("error");
    deactivateBuzzer();
    setErrorMessage(
      `Unable to reach camera stream at ${activeStreamUrl}. Verify ESP32-CAM is powered, connected to Wi-Fi, and your computer is on the same subnet.`
    );
  }, [streamMode, proxyStreamUrl, deactivateBuzzer, activeStreamUrl]);

  // Watchdog timer: Break out of infinite "connecting" state if stream fails to respond
  useEffect(() => {
    if (streamState !== "connecting" && streamState !== "reconnecting") return;

    const timeoutMs = streamMode === "snapshot" ? 18000 : 8000;
    const timer = setTimeout(() => {
      console.warn(`[LiveStreamViewer] Stream connection timed out after ${timeoutMs}ms.`);
      handleStreamError();
    }, timeoutMs);

    return () => clearTimeout(timer);
  }, [streamState, streamKey, streamMode, handleStreamError]);

  const handleManualCaptureSnapshot = async () => {
    setSnapshotLoading(true);
    try {
      // Attempt 1: Grab frame directly from active stream canvas if streaming (instant, zero mutex contention with Port 81)
      if (imgRef.current && imgRef.current.complete && (imgRef.current.naturalWidth || 0) > 0) {
        try {
          const c = document.createElement("canvas");
          c.width = imgRef.current.naturalWidth || 640;
          c.height = imgRef.current.naturalHeight || 480;
          const ctx = c.getContext("2d");
          if (ctx) {
            ctx.drawImage(imgRef.current, 0, 0);
            const dataUrl = c.toDataURL("image/jpeg", 0.9);
            const base64Data = dataUrl.split(",")[1];
            if (base64Data) {
              const saveRes = await fetch("/api/camera/snapshot", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  deviceId: device.deviceId,
                  imageBase64: base64Data,
                }),
              });
              if (saveRes.ok) {
                const savedData = await saveRes.json();
                const permUrl = savedData.imageUrl || savedData.event?.imageUrl;
                if (permUrl) {
                  onSnapshotCaptured?.(permUrl);
                  setLatestAnnouncement("✅ Snapshot saved permanently to Image Gallery");
                  return;
                }
              }
            }
          }
        } catch {
          // Cross-origin canvas or inactive image; fall back to Port 80 proxy capture
        }
      }

      // Attempt 2: Fetch fresh frame from camera Port 80 and persist to backend
      if (device.ipAddress) {
        const res = await fetch(
          `/api/camera/snapshot?ip=${encodeURIComponent(device.ipAddress)}&deviceId=${encodeURIComponent(device.deviceId)}&save=true`,
          { headers: { Accept: "application/json" } }
        );
        if (res.ok) {
          const data = await res.json();
          const permUrl = data.imageUrl || data.event?.imageUrl;
          if (permUrl) {
            onSnapshotCaptured?.(permUrl);
            setLatestAnnouncement("✅ Snapshot saved permanently to Image Gallery");
            return;
          }
        }
      }

      setLatestAnnouncement("⚠️ Could not capture snapshot — verify camera connection");
    } catch (err) {
      console.error("[Snapshot] Capture error:", err);
      setLatestAnnouncement("⚠️ Snapshot capture failed");
    } finally {
      setSnapshotLoading(false);
    }
  };

  const toggleFullscreen = () => {
    if (!streamContainerRef.current) return;
    if (!document.fullscreenElement) {
      streamContainerRef.current.requestFullscreen().catch(() => { });
    } else {
      document.exitFullscreen().catch(() => { });
    }
  };

  return (
    <div
      ref={streamContainerRef}
      className={`rounded-xl border overflow-hidden flex flex-col shadow-2xl relative transition-all ${isBuzzerSounding
        ? "border-rose-500 shadow-rose-950/80 ring-2 ring-rose-500/50"
        : "border-[#1b3223] bg-[#0c1710]"
        }`}
    >
      {/* Top Stream Header Bar */}
      <div className="p-3.5 bg-[#0f1d14] border-b border-[#1b3223] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-2.5 h-2.5 rounded-full ${isBuzzerSounding
              ? "bg-rose-500 animate-ping"
              : streamState === "streaming"
                ? "bg-emerald-400 animate-pulse"
                : streamState === "connecting" || streamState === "reconnecting"
                  ? "bg-amber-400 animate-ping"
                  : streamState === "error"
                    ? "bg-rose-500"
                    : "bg-zinc-600"
              }`}
          />
          <div>
            <div className="text-xs font-bold text-white flex items-center gap-2">
              <span>{device.deviceName}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#172a1e] text-emerald-400 font-mono border border-emerald-800">
                {device.metadata.cameraSensor || "OV3660"}
              </span>
              {aiEnabled && (
                <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 font-bold border border-purple-800/80 flex items-center gap-1">
                  <Sparkles className="w-2.5 h-2.5" />
                  AI Vision Active
                </span>
              )}
              {isBuzzerSounding && (
                <span className="text-[9px] px-2 py-0.5 rounded bg-rose-600 text-white font-extrabold uppercase animate-pulse flex items-center gap-1">
                  <Bell className="w-3 h-3 fill-current" />
                  BUZZER ALARM ACTIVE
                </span>
              )}
            </div>
            <p className="text-[10px] text-[#6b8575] font-mono">
              IP: {device.ipAddress || "Unassigned"} • Model: {device.metadata.hardwareModel}
            </p>
          </div>
        </div>

        {/* AI, Buzzer & Stream Status Controls */}
        <div className="flex items-center gap-2">
          {/* USB Live Preview vs Wi-Fi MJPEG Toggle */}
          <button
            type="button"
            onClick={async () => {
              const next = !useUsbPreview;
              setUseUsbPreview(next);
              await fetch("/api/usb/stream", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ deviceId: device.deviceId, action: next ? "start" : "stop" }),
              }).catch(() => {});
            }}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
              useUsbPreview
                ? "bg-emerald-950/90 text-emerald-300 border-emerald-500/50"
                : "bg-[#111f16] text-[#9cb5a6] border-[#1b3223] hover:text-white"
            }`}
            title="Switch between Wi-Fi MJPEG stream and USB Live Preview"
          >
            {useUsbPreview ? "Mode: USB Preview" : "Mode: Wi-Fi MJPEG"}
          </button>

          {/* Buzzer Mute / Enable Toggle */}
          <button
            onClick={() => {
              if (isBuzzerSounding) {
                deactivateBuzzer();
              }
              setBuzzerEnabled(!buzzerEnabled);
            }}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${isBuzzerSounding
              ? "bg-rose-600 hover:bg-rose-500 text-white border-rose-400 shadow-md animate-bounce"
              : buzzerEnabled
                ? "bg-emerald-950/80 text-emerald-300 border-emerald-700 hover:bg-emerald-900"
                : "bg-zinc-900 text-zinc-500 border-zinc-800 hover:text-zinc-300"
              }`}
            title={
              isBuzzerSounding
                ? "Click to SILENCE BUZZER NOW"
                : buzzerEnabled
                  ? "Buzzer Alarm is Armed"
                  : "Buzzer Alarm is Muted"
            }
          >
            {isBuzzerSounding ? (
              <>
                <Bell className="w-3.5 h-3.5 animate-spin" />
                <span>SILENCE BUZZER</span>
              </>
            ) : buzzerEnabled ? (
              <>
                <Bell className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Buzzer: ARMED</span>
              </>
            ) : (
              <>
                <BellOff className="w-3.5 h-3.5 text-zinc-500" />
                <span className="hidden sm:inline">Buzzer: MUTED</span>
              </>
            )}
          </button>

          {/* Voice Speech Toggle */}
          <button
            onClick={() => setAudioAnnounce(!audioAnnounce)}
            className={`px-2 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors ${audioAnnounce
              ? "bg-emerald-950/80 text-emerald-300 border-emerald-700 hover:bg-emerald-900"
              : "bg-zinc-900 text-zinc-500 border-zinc-800 hover:text-zinc-300"
              }`}
            title={audioAnnounce ? "Voice Announcement Active" : "Voice Announcement Muted"}
          >
            {audioAnnounce ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          {proxyStreamUrl && (
            <button
              onClick={() => {
                const nextMode: StreamTransportMode =
                  streamMode === "direct"
                    ? "proxy"
                    : streamMode === "proxy"
                      ? "snapshot"
                      : "direct";
                setStreamMode(nextMode);
                setStreamKey(Date.now());
                if (streamState === "streaming" || streamState === "error") {
                  setStreamState("connecting");
                }
              }}
              className={`text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded border transition-colors ${
                streamMode === "snapshot"
                  ? "bg-amber-950/80 text-amber-300 border-amber-700 hover:bg-amber-900"
                  : streamMode === "proxy"
                    ? "bg-purple-950/80 text-purple-300 border-purple-700 hover:bg-purple-900"
                    : "bg-emerald-950/80 text-emerald-300 border-emerald-700 hover:bg-emerald-900"
              }`}
              title="Click to cycle modes: Direct (Port 81) -> Proxy (Port 81) -> Snapshot (Port 80)"
            >
              {streamMode === "snapshot"
                ? "Mode: Snapshot"
                : streamMode === "proxy"
                  ? "Mode: Proxy"
                  : "Mode: Direct"}
            </button>
          )}

          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${streamState === "streaming"
              ? "bg-emerald-950/80 text-emerald-300 border-emerald-700"
              : streamState === "connecting" || streamState === "reconnecting"
                ? "bg-amber-950/80 text-amber-300 border-amber-700"
                : streamState === "error"
                  ? "bg-rose-950/80 text-rose-300 border-rose-700"
                  : "bg-zinc-900 text-zinc-400 border-zinc-800"
              }`}
          >
            {streamState}
          </span>
        </div>
      </div>

      {/* Main Stream Canvas & AI Bounding Box Viewport */}
      <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
        {/* Streaming Video Image */}
        {(streamState === "streaming" || streamState === "connecting" || streamState === "reconnecting") &&
          activeStreamUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              ref={imgRef}
              key={streamKey}
              src={`${activeStreamUrl}${activeStreamUrl.includes("?") ? "&" : "?"}t=${streamKey}`}
              alt="Live ESP32-CAM MJPEG Stream"
              className="w-full h-full object-contain select-none"
              onLoad={handleStreamLoaded}
              onError={handleStreamError}
            />
          )}

        {/* AI Bounding Box Canvas Overlay */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none z-10"
        />

        {/* Buzzer Sounding Warning Banner Overlay */}
        {isBuzzerSounding && (
          <div className="absolute top-3 left-4 right-4 z-30 animate-pulse">
            <div className="p-3 px-4 rounded-xl bg-rose-950/95 border-2 border-rose-500 text-white text-xs font-black flex items-center justify-between shadow-2xl">
              <div className="flex items-center gap-3">
                <span className="p-1.5 rounded-lg bg-rose-600 text-white animate-bounce">
                  <Bell className="w-4 h-4 fill-current" />
                </span>
                <div>
                  <div className="tracking-wide text-rose-200">
                    🚨 INTRUDER DETECTED — BUZZER SOUNDING!
                  </div>
                  <div className="text-[10px] text-zinc-300 font-normal">
                    {isCapturingIntruder
                      ? "Capturing intruder image snapshot to disarm buzzer..."
                      : "Camera active: Buzzer will turn off once photo is captured."}
                  </div>
                </div>
              </div>
              <button
                onClick={deactivateBuzzer}
                className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[10px] uppercase font-bold border border-rose-400 shadow-md"
              >
                Silence Alarm
              </button>
            </div>
          </div>
        )}

        {/* Detection Announcement Banner */}
        {!isBuzzerSounding && latestAnnouncement && (
          <div className="absolute top-3 left-4 right-4 z-20 animate-in slide-in-from-top-3 duration-300">
            <div className="p-2.5 px-4 rounded-xl bg-black/85 backdrop-blur-md border border-emerald-500/80 text-white text-xs font-bold flex items-center justify-between shadow-2xl">
              <div className="flex items-center gap-2.5">
                <span className="p-1 rounded-md bg-emerald-500 text-black">
                  <Sparkles className="w-4 h-4" />
                </span>
                <span>{latestAnnouncement}</span>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider bg-emerald-950/90 px-2 py-0.5 rounded border border-emerald-800">
                EVIDENCE RECORDED
              </span>
            </div>
          </div>
        )}

        {/* Loading Spinner */}
        {(streamState === "connecting" || streamState === "reconnecting") && (
          <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-3 z-10">
            <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin" />
            <p className="text-xs font-medium text-emerald-200">
              Connecting to W.A.T.C.H camera...
            </p>
          </div>
        )}

        {/* Disconnected State */}
        {streamState === "disconnected" && (
          <div className="p-8 text-center max-w-md z-10">
            <div className="w-12 h-12 rounded-full bg-[#122217] border border-[#1b3223] flex items-center justify-center mx-auto mb-3 text-emerald-500">
              <Camera className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-semibold text-white mb-1">Camera Stream Inactive</h4>
            <p className="text-xs text-[#769381] mb-4">
              Select Connect to display the live OV3660 camera feed directly in this dashboard.
            </p>
            <button
              onClick={handleConnect}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs flex items-center gap-2 mx-auto transition-colors shadow-md shadow-emerald-700/30"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Connect Live Camera
            </button>
          </div>
        )}

        {/* Error State */}
        {streamState === "error" && (
          <div className="p-6 text-center max-w-lg bg-rose-950/20 border border-rose-900/40 rounded-xl m-4 z-10">
            <AlertCircle className="w-9 h-9 text-rose-400 mx-auto mb-2" />
            <h4 className="text-xs font-bold text-rose-200 uppercase tracking-wider mb-1">
              Stream Connection Failed
            </h4>
            <p className="text-[11px] text-rose-300/90 mb-4 leading-relaxed font-mono">
              {errorMessage}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={handleReconnect}
                className="px-3 py-1.5 rounded-lg bg-rose-900/40 hover:bg-rose-900/60 border border-rose-700 text-rose-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Connection
              </button>
              {snapshotProxyUrl && (
                <button
                  onClick={() => {
                    setStreamMode("snapshot");
                    setStreamState("connecting");
                    setStreamKey(Date.now());
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-900/60 hover:bg-emerald-900/90 border border-emerald-500 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Capture Snapshot (Port 80)
                </button>
              )}
              {proxyStreamUrl && (
                <button
                  onClick={() => {
                    setStreamMode(streamMode === "proxy" ? "direct" : "proxy");
                    setStreamState("connecting");
                    setStreamKey(Date.now());
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-emerald-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  {streamMode === "proxy" ? "Try Direct Stream" : "Try Server Proxy"}
                </button>
              )}
              {baseStreamUrl && (
                <a
                  href={baseStreamUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-xs text-emerald-300"
                >
                  Open in New Tab
                </a>
              )}
              <button
                onClick={handleDisconnect}
                className="px-3 py-1.5 rounded-lg bg-[#14261b] hover:bg-[#1a3324] border border-[#1b3223] text-xs text-[#9cb5a6]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Live HUD Overlay (when streaming) */}
        {streamState === "streaming" && (
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-none z-10">
            <div className="px-2.5 py-1 rounded bg-black/60 backdrop-blur-sm border border-white/10 text-[10px] font-mono text-emerald-400 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
              LIVE FEED • 640x480 VGA
            </div>
            {isAnalyzing && (
              <div className="px-2.5 py-1 rounded bg-purple-950/80 backdrop-blur-sm border border-purple-500/40 text-[10px] font-mono text-purple-300 flex items-center gap-1.5">
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                Scanning Subjects...
              </div>
            )}
            <div className="px-2 py-0.5 rounded bg-black/60 backdrop-blur-sm border border-white/10 text-[10px] font-mono text-white/80">
              OV3660 • {streamMode.toUpperCase()}
            </div>
          </div>
        )}

      </div>

      {/* Control Toolbar */}
      <div className="p-3 bg-[#0a140d] border-t border-[#1b3223] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {streamState === "streaming" || streamState === "connecting" ? (
            <button
              onClick={handleDisconnect}
              className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-800 text-rose-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Disconnect
            </button>
          ) : (
            <button
              onClick={handleConnect}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm shadow-emerald-700/30"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Connect
            </button>
          )}

          <button
            onClick={() => setAiEnabled(!aiEnabled)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${aiEnabled
              ? "bg-purple-950/80 hover:bg-purple-900 text-purple-300 border-purple-700"
              : "bg-[#111f16] hover:bg-[#182d20] border-[#1b3223] text-zinc-400"
              }`}
            title="Toggle AI Human & Wildlife Detection"
          >
            <Scan className="w-3.5 h-3.5" />
            AI Detection: {aiEnabled ? "ON" : "OFF"}
          </button>

          <button
            onClick={() => triggerAiDetection()}
            disabled={isAnalyzing}
            className="px-3 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-300 text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50"
            title="Manually analyze current camera frame"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            {isAnalyzing ? "Analyzing..." : "Analyze Frame"}
          </button>

          <button
            onClick={handleManualCaptureSnapshot}
            disabled={snapshotLoading}
            className="px-3 py-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-emerald-300 hover:text-emerald-100 text-xs font-medium flex items-center gap-1.5 transition-colors"
          >
            <Camera className="w-3.5 h-3.5 text-emerald-400" />
            {snapshotLoading ? "Capturing..." : "Snapshot"}
          </button>

          <button
            onClick={() => setShowSimulateDrawer(!showSimulateDrawer)}
            className="px-3 py-1.5 rounded-lg bg-[#15281b] hover:bg-[#1d3826] border border-emerald-700/50 text-emerald-300 text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <span>🎯 Demo Simulator</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={toggleFullscreen}
            className="p-1.5 rounded-lg bg-[#111f16] hover:bg-[#182d20] border border-[#1b3223] text-[#9cb5a6] hover:text-white transition-colors"
            aria-label="Toggle Fullscreen"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Simulation Drawer: Demo Test Passing Objects & Buzzer */}
      {showSimulateDrawer && (
        <div className="p-3.5 bg-[#08100b] border-t border-[#1b3223] animate-in slide-in-from-top-2 duration-200">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
              [DEMO SIMULATION ONLY] Test Intruder Detection & Buzzer Auto-Shutoff:
            </span>
            <span className="text-[10px] text-[#5f7d6a]">
              Buzzer sounds immediately on detection and silences as soon as the image is captured
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Humans */}
            <button
              onClick={() => triggerAiDetection("woman")}
              className="px-2.5 py-1 rounded-lg bg-purple-950/80 hover:bg-purple-900 border border-purple-700 text-purple-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <User className="w-3 h-3 text-purple-400" />
              Test: Woman (Sounds Buzzer → Captures Image → Silences)
            </button>

            <button
              onClick={() => triggerAiDetection("man")}
              className="px-2.5 py-1 rounded-lg bg-purple-950/80 hover:bg-purple-900 border border-purple-700 text-purple-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <User className="w-3 h-3 text-cyan-400" />
              Test: Man (Sounds Buzzer → Captures Image → Silences)
            </button>

            {/* Wildlife */}
            <button
              onClick={() => triggerAiDetection("Bengal Tiger")}
              className="px-2.5 py-1 rounded-lg bg-[#0e1d13] hover:bg-[#172d1f] border border-amber-700/60 text-amber-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <PawPrint className="w-3 h-3 text-amber-400" />
              Test: Bengal Tiger
            </button>

            <button
              onClick={() => triggerAiDetection("Spotted Deer")}
              className="px-2.5 py-1 rounded-lg bg-[#0e1d13] hover:bg-[#172d1f] border border-emerald-700/60 text-emerald-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <PawPrint className="w-3 h-3 text-emerald-400" />
              Test: Spotted Deer
            </button>

            <button
              onClick={() => triggerAiDetection("Black Bear")}
              className="px-2.5 py-1 rounded-lg bg-[#0e1d13] hover:bg-[#172d1f] border border-emerald-700/60 text-emerald-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <PawPrint className="w-3 h-3 text-emerald-400" />
              Test: Black Bear
            </button>
          </div>
        </div>
      )}

      {/* Captured Intruder Evidence Panel */}
      {capturedIntruder && (
        <div className="p-4 bg-[#0a160e] border-t-2 border-emerald-500/60 text-xs animate-in slide-in-from-top-3 duration-300">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="p-1 rounded-md bg-emerald-500 text-black">
                <CheckCircle2 className="w-4 h-4" />
              </span>
              <div>
                <h4 className="font-extrabold text-white text-xs flex items-center gap-2">
                  <span>Intruder Photo Captured & Evidence Stored</span>
                  <span className="text-[10px] px-2 py-0.2 rounded bg-emerald-950 text-emerald-400 font-mono border border-emerald-800">
                    Buzzer Silenced Automatically
                  </span>
                </h4>
                <p className="text-[11px] text-[#769381]">
                  The buzzer alarm sounded when this subject entered the frame and automatically turned off upon successful photo capture.
                </p>
              </div>
            </div>
            <button
              onClick={() => setCapturedIntruder(null)}
              className="p-1 text-zinc-400 hover:text-white"
              title="Dismiss Intruder Card"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 bg-[#08110b] p-3 rounded-xl border border-[#1b3223]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={capturedIntruder.imageUrl}
              alt={capturedIntruder.label}
              className="w-32 h-24 object-cover rounded-lg border border-emerald-600/50 shrink-0"
            />
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-bold text-white text-sm">{capturedIntruder.label}</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 font-mono font-bold">
                  {(capturedIntruder.confidence * 100).toFixed(0)}% Confidence
                </span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#16271c] text-[#8ca896] uppercase font-mono">
                  {capturedIntruder.category}
                </span>
              </div>
              <p className="text-[11px] text-[#769381] font-mono">
                Captured Time: <span className="text-white">{capturedIntruder.timestamp}</span>
              </p>
              <p className="text-[11px] text-emerald-400 flex items-center gap-1 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Evidence successfully indexed in field monitoring registry.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Live Detection Feed (Recent sightings on this camera) */}
      {detectionHistory.length > 0 && (
        <div className="p-3 bg-[#0c1710] border-t border-[#1b3223] text-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-emerald-400" />
              Recent Camera Sightings ({detectionHistory.length})
            </span>
            <button
              onClick={() => setDetectionHistory([])}
              className="text-[10px] text-[#5f7d6a] hover:text-white"
            >
              Clear Log
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {detectionHistory.map((item, idx) => {
              const isHuman = item.category === "human" || item.label === "Man" || item.label === "Woman";
              return (
                <div
                  key={idx}
                  className={`p-2 rounded-lg border shrink-0 flex items-center gap-2.5 ${isHuman
                    ? "bg-purple-950/40 border-purple-800/60 text-purple-200"
                    : "bg-[#0f1d14] border-emerald-800/60 text-emerald-200"
                    }`}
                >
                  <span
                    className={`p-1.5 rounded-md ${isHuman ? "bg-purple-900 text-purple-300" : "bg-emerald-950 text-emerald-400"
                      }`}
                  >
                    {isHuman ? <User className="w-3.5 h-3.5" /> : <PawPrint className="w-3.5 h-3.5" />}
                  </span>
                  <div>
                    <div className="font-bold text-white flex items-center gap-1.5">
                      <span>{item.label}</span>
                      <span className="text-[10px] font-mono text-emerald-400">
                        {(item.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <span className="text-[10px] text-[#6b8575] font-mono">{item.detectedAt}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
