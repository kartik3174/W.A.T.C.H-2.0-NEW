"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import {
  Shield,
  ShieldCheck,
  Lock,
  Mail,
  Eye,
  EyeOff,
  Radio,
  Camera,
  Cpu,
  Thermometer,
  AlertTriangle,
  Info,
  CheckCircle2,
  KeyRound,
  Users,
} from "lucide-react";

function sanitizeRedirectTarget(raw: string | null): string {
  if (!raw) return "/dashboard";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/dashboard";
  }
  return trimmed;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const from = sanitizeRedirectTarget(searchParams.get("from"));

  const [activeTab, setActiveTab] = useState<"login" | "policy">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingSession, setExistingSession] = useState<{
    displayName: string;
    email: string;
    role: string;
  } | null>(null);

  // Check if an existing session is active without automatically redirecting
  useEffect(() => {
    fetch("/api/auth/session")
      .then((res) => res.json())
      .then((data) => {
        if (data.authenticated && data.user) {
          setExistingSession(data.user);
        }
      })
      .catch(() => {});
  }, []);

  const handleSignOutExisting = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setExistingSession(null);
      setError(null);
    } catch {
      setExistingSession(null);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || "Invalid credentials or unauthorized account.");
      }

      // Successful authentication: navigate to target dashboard
      router.push(from);
    } catch (err: any) {
      setError(err.message || "Authentication failed. Please verify your credentials.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#030806] text-zinc-100 flex items-center justify-center p-4 sm:p-6 lg:p-8 relative overflow-hidden font-sans select-none">
      {/* Background Ambient Glows & Grid */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-emerald-950/20 via-zinc-950/60 to-[#030806] pointer-events-none" />
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Subtle Grid Pattern Overlay */}
      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage: `linear-gradient(#10b981 1px, transparent 1px), linear-gradient(90deg, #10b981 1px, transparent 1px)`,
          backgroundSize: "48px 48px",
        }}
      />

      {/* Main Container Card */}
      <div className="w-full max-w-5xl bg-[#08120c]/90 border border-[#163523] rounded-3xl shadow-2xl shadow-black/80 backdrop-blur-xl relative z-10 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* ========================================================================= */}
        {/* LEFT PANEL: Branding, Emblem & Conservation Security Highlights          */}
        {/* ========================================================================= */}
        <div className="lg:col-span-5 p-8 sm:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#163523] bg-gradient-to-br from-[#0a1810]/70 via-[#07130c]/50 to-[#040c07]/80 relative overflow-hidden">
          {/* Subtle Radar Scan Animation Effect */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 pointer-events-none opacity-20">
            <div className="absolute inset-0 rounded-full border border-emerald-500/40 animate-ping duration-[4000ms]" />
            <div className="absolute inset-4 rounded-full border border-emerald-400/30" />
            <div className="absolute inset-16 rounded-full border border-emerald-400/20" />
            <div className="absolute inset-28 rounded-full border border-emerald-400/15" />
          </div>

          {/* Top Brand Header with Uploaded Logo */}
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-emerald-500/40 shadow-lg shadow-emerald-950/50 bg-[#051109] flex-shrink-0">
                <Image
                  src="/images/watch-logo.jpg"
                  alt="W.A.T.C.H. Emblem"
                  fill
                  className="object-cover"
                  priority
                />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-mono tracking-wider text-emerald-400 uppercase font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Restricted System
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-white mt-1">W.A.T.C.H.</h1>
                <p className="text-xs text-emerald-300/80 font-medium tracking-wide">
                  Wildlife AI Tracking & Conservation Hub
                </p>
              </div>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed mb-6">
              Centralized wildlife telemetric command platform unifying AI-Thinker ESP32-CAM camera traps, HC-SR501 PIR autonomous triggers, microclimate telemetry, and real-time neural species classification.
            </p>

            {/* Tactical Subsystem Status Matrix */}
            <div className="space-y-2.5 font-mono text-[11px]">
              <div className="flex items-center justify-between p-2 rounded-xl bg-[#09170e]/80 border border-[#163020]">
                <div className="flex items-center gap-2 text-zinc-300">
                  <Camera className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Edge Camera Traps</span>
                </div>
                <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                  OV2640 / MJPEG
                </span>
              </div>

              <div className="flex items-center justify-between p-2 rounded-xl bg-[#09170e]/80 border border-[#163020]">
                <div className="flex items-center gap-2 text-zinc-300">
                  <Radio className="w-3.5 h-3.5 text-teal-400" />
                  <span>Motion Ingestion</span>
                </div>
                <span className="text-[10px] text-teal-400 bg-teal-500/10 px-2 py-0.5 rounded-md border border-teal-500/20">
                  HC-SR501 PIR
                </span>
              </div>

              <div className="flex items-center justify-between p-2 rounded-xl bg-[#09170e]/80 border border-[#163020]">
                <div className="flex items-center gap-2 text-zinc-300">
                  <Cpu className="w-3.5 h-3.5 text-amber-400" />
                  <span>Neural Species Triage</span>
                </div>
                <span className="text-[10px] text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20">
                  YOLOv8 Wildlife
                </span>
              </div>

              <div className="flex items-center justify-between p-2 rounded-xl bg-[#09170e]/80 border border-[#163020]">
                <div className="flex items-center gap-2 text-zinc-300">
                  <Thermometer className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Environmental Telemetry</span>
                </div>
                <span className="text-[10px] text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded-md border border-cyan-500/20">
                  DHT11 °C / %RH
                </span>
              </div>
            </div>
          </div>

          {/* Footer Security Watermark */}
          <div className="mt-8 pt-4 border-t border-[#163523]/60 flex items-center justify-between text-[10px] text-zinc-500 font-mono">
            <span>VERSION 2.0.4-HARDWARE</span>
            <span className="flex items-center gap-1 text-emerald-500/70">
              <Shield className="w-3 h-3" /> SECURE CONSOLE
            </span>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* RIGHT PANEL: Interactive Animated Tab Switcher & Authentication Form     */}
        {/* ========================================================================= */}
        <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center bg-[#061009]/95 relative">
          {/* Animated Tab Switcher Navigation */}
          <div className="relative mb-8 bg-[#0b1b10] p-1.5 rounded-2xl border border-[#1a3824] flex items-center">
            {/* Sliding Active Pill Background */}
            <div
              className={`absolute top-1.5 bottom-1.5 w-[calc(50%-6px)] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 shadow-lg shadow-emerald-950/50 transition-all duration-300 ease-out ${
                activeTab === "login" ? "left-1.5" : "left-[calc(50%+3px)]"
              }`}
            />

            <button
              type="button"
              onClick={() => setActiveTab("login")}
              className={`relative z-10 w-1/2 py-2.5 text-xs font-semibold rounded-xl transition-colors duration-200 flex items-center justify-center gap-2 ${
                activeTab === "login" ? "text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span>Operator Sign In</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("policy")}
              className={`relative z-10 w-1/2 py-2.5 text-xs font-semibold rounded-xl transition-colors duration-200 flex items-center justify-center gap-2 ${
                activeTab === "policy" ? "text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Shield className="w-4 h-4" />
              <span>Authorization Policy</span>
            </button>
          </div>

          {/* Tab 1: Operator Sign In Form */}
          <div
            className={`transition-all duration-300 transform ${
              activeTab === "login"
                ? "opacity-100 translate-x-0 block"
                : "opacity-0 -translate-x-4 pointer-events-none hidden"
            }`}
          >
            <div className="mb-6">
              <h2 className="text-xl font-bold text-white tracking-tight">Conservation Station Login</h2>
              <p className="text-xs text-zinc-400 mt-1">
                Enter your authorized credentials to access station controls and sensor telemetry.
              </p>
            </div>

            {existingSession && (
              <div className="mb-6 p-4 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-xs animate-in fade-in duration-200">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] uppercase font-mono tracking-wider text-emerald-400 block font-semibold">
                      Active Operator Session
                    </span>
                    <span className="font-semibold text-white text-sm block">
                      {existingSession.displayName}
                    </span>
                    <span className="text-[11px] text-zinc-400 font-mono">
                      {existingSession.email} • {existingSession.role}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSignOutExisting}
                      className="px-2.5 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/80 border border-red-500/40 text-red-200 text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      Sign Out
                    </button>
                    <button
                      type="button"
                      onClick={() => router.push(from)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] transition-colors cursor-pointer shadow-md shadow-emerald-950"
                    >
                      Enter Console →
                    </button>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="mb-6 p-3.5 rounded-xl bg-red-950/50 border border-red-500/40 text-red-200 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
                <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <span className="font-semibold block">Authentication Blocked</span>
                  <span className="text-[11px] text-red-300/90">{error}</span>
                </div>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5" htmlFor="email-input">
                  Authorized Station Email
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    id="email-input"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="warden@watch.conservation"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0a170f] border border-[#1b3a24] text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-zinc-300" htmlFor="password-input">
                    Security Key / Password
                  </label>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    id="password-input"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-[#0a170f] border border-[#1b3a24] text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-zinc-500 hover:text-zinc-300 transition-colors"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl font-semibold text-xs text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.99] transition-all duration-150 shadow-lg shadow-emerald-950/50 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {loading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                      <span>Verifying Credentials...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Sign In to Console</span>
                    </>
                  )}
                </button>
              </div>

              <div className="p-3 rounded-xl bg-[#09150d] border border-[#142d1d] text-[11px] text-zinc-400 flex items-start gap-2 mt-4">
                <Info className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                <span>
                  All authentication attempts are cryptographically verified and recorded. Unauthorized intrusion is strictly prohibited.
                </span>
              </div>
            </form>
          </div>

          {/* Tab 2: Security & Authorization Policy Information */}
          <div
            className={`transition-all duration-300 transform ${
              activeTab === "policy"
                ? "opacity-100 translate-x-0 block"
                : "opacity-0 translate-x-4 pointer-events-none hidden"
            }`}
          >
            <div className="mb-6">
              <h2 className="text-xl font-bold text-white tracking-tight">Restricted Access Governance</h2>
              <p className="text-xs text-zinc-400 mt-1">
                W.A.T.C.H. is an isolated conservation utility. Public account registration is disabled.
              </p>
            </div>

            <div className="space-y-3 mb-6 text-xs text-zinc-300">
              <div className="p-3.5 rounded-xl bg-[#09150d] border border-[#163522]">
                <div className="flex items-center gap-2 font-semibold text-emerald-400 mb-1">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Station Administrator</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Full control: provisions hardware credentials, configures alert thresholds, manages authorized personnel allowlists, and administers firmware updates.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[#09150d] border border-[#163522]">
                <div className="flex items-center gap-2 font-semibold text-teal-400 mb-1">
                  <Users className="w-4 h-4" />
                  <span>Field Operator</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Operational surveillance: inspects live camera streams, reviews PIR capture galleries, monitors DHT11 microclimate data, and silences deterrent buzzers.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[#09150d] border border-[#163522]">
                <div className="flex items-center gap-2 font-semibold text-zinc-400 mb-1">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Conservation Researcher</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Analytical access: reads biodiversity analytics, historical event logs, species frequency graphs, and environmental trends without actuator controls.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-500/20 text-xs text-emerald-300/90 mb-6">
              <p className="font-semibold text-emerald-300 mb-1">Need Station Access?</p>
              <p className="text-[11px] text-zinc-400">
                To request credentials, submit your operational requisition to your Station Director or email{" "}
                <span className="text-emerald-400 font-mono">admin@watch.conservation</span>.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab("login")}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Return to Operator Sign In</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full bg-[#030806] flex items-center justify-center text-emerald-400 font-mono text-xs">
          Loading Conservation Portal...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
