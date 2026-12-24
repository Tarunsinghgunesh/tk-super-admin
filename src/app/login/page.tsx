"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ChevronDown, Download, KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";

const TEAM_DOMAIN_SHORTCUTS = [
  { label: "Tarun (Founder)", email: "founder@tkwebsolutions.in" },
  { label: "Krishna (Manager)", email: "manager@tkwebsolutions.in" },
  { label: "Dinesh (Accounts)", email: "dinesh@tkwebsolutions.in" },
  { label: "Anirudh (Media Head)", email: "studio@tkwebsolutions.in" },
  { label: "Prince (Media)", email: "prince@tkwebsolutions.in" },
];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("founder@tkwebsolutions.in");
  const [mode, setMode] = useState<"otp" | "passcode">("otp");
  const [credential, setCredential] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [showEmergencyPasscode, setShowEmergencyPasscode] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const isBlocked = params.get("blocked") === "1";
      const nextParam = params.get("next") || "/";
      const safeNext =
        nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";

      if (isBlocked) {
        setError(
          "Your Vault access is currently disabled or temporarily OTP-locked. Contact Founder (Tarun Singh)."
        );
      } else {
        const checkExistingSession = async () => {
          try {
            const res = await fetch("/api/auth/session", { cache: "no-store" });
            if (res.ok) {
              router.replace(safeNext);
            }
          } catch {
            // Stay on login if offline/unauthenticated
          }
        };
        checkExistingSession();

        const onResume = () => {
          if (document.visibilityState === "visible") {
            checkExistingSession();
          }
        };
        document.addEventListener("visibilitychange", onResume);
        window.addEventListener("pageshow", onResume);
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.register("/sw.js").catch(() => undefined);
        }
        const handler = (e: Event) => {
          e.preventDefault();
          setInstallEvent(e as BeforeInstallPromptEvent);
        };
        window.addEventListener("beforeinstallprompt", handler);
        return () => {
          document.removeEventListener("visibilitychange", onResume);
          window.removeEventListener("pageshow", onResume);
          window.removeEventListener("beforeinstallprompt", handler);
        };
      }
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      }
    }
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, [router]);

  async function parseResponsePayload(
    res: Response
  ): Promise<{ error?: string; message?: string; challengeToken?: string; role?: string }> {
    const raw = await res.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw) as {
        error?: string;
        message?: string;
        challengeToken?: string;
        role?: string;
      };
    } catch {
      return { error: raw.slice(0, 300) };
    }
  }

  async function handleRequestOtp() {
    setError(null);
    setInfo(null);
    const clean = email.trim().toLowerCase();
    if (!clean.endsWith("@tkwebsolutions.in")) {
      setError("403 Forbidden: Only official @tkwebsolutions.in team emails are allowed.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: clean,
          mode: "otp_request",
          website_hp: honeypot,
        }),
      });
      const json = await parseResponsePayload(res);
      if (!res.ok) {
        setError(json.error || `Request failed (HTTP ${res.status}).`);
      } else {
        setOtpSent(true);
        setChallengeToken(json.challengeToken || "");
        setInfo(json.message || "OTP sent to your @tkwebsolutions.in email.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reach login API.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const clean = email.trim().toLowerCase();
    if (!clean.endsWith("@tkwebsolutions.in")) {
      setError("403 Forbidden: Only official @tkwebsolutions.in team emails are allowed.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: clean,
          mode: mode === "passcode" ? "passcode" : "otp_verify",
          credential,
          challengeToken: mode === "otp" ? challengeToken : undefined,
          website_hp: honeypot,
        }),
      });
      const json = await parseResponsePayload(res);
      if (!res.ok) {
        setError(json.error || `Authentication failed (HTTP ${res.status}).`);
      } else {
        const nextParam =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("next") || "/"
            : "/";
        const safeNext =
          nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
        router.replace(safeNext);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reach login API.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10 bg-gradient-to-br from-[#FFF5F7] via-white to-[#FFE4E8]">
      <div className="w-full max-w-md glass-card rounded-3xl p-6 sm:p-8 shadow-2xl border border-[#FDE2E7]">
        <div className="flex flex-col items-center text-center mb-6">
          <Image
            src="/images/logo.webp"
            alt="TK Web Solutions"
            width={64}
            height={64}
            className="h-16 w-16 rounded-2xl shadow-lg border border-[#FDE2E7] bg-white object-contain p-1.5 mb-3"
          />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-1 text-[11px] font-bold text-[#8B1E3F] mb-2">
            <ShieldCheck className="h-3.5 w-3.5" />
            STRICT @tkwebsolutions.in OTP VAULT
          </span>
          <h1 className="text-2xl font-extrabold text-[#1F171A] tracking-tight">
            TK Team Command Vault
          </h1>
          <p className="text-xs text-[#6B5A60] mt-1">
            Role-based access • Bharatpur, Rajasthan
          </p>
        </div>

        {/* Team Role Email Shortcuts */}
        <div className="mb-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B5A60] mb-1.5">
            Select Team Member Email
          </p>
          <div className="flex flex-wrap gap-1.5">
            {TEAM_DOMAIN_SHORTCUTS.map((member) => (
              <button
                key={member.email}
                type="button"
                onClick={() => {
                  setEmail(member.email);
                  setOtpSent(false);
                  setChallengeToken("");
                  setCredential("");
                  setError(null);
                  setInfo(null);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                  email.trim().toLowerCase() === member.email
                    ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                    : "bg-[#FFF8F9] text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
                }`}
              >
                {member.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="sr-only" aria-hidden="true">
            <label htmlFor="website_hp">Website</label>
            <input
              id="website_hp"
              name="website_hp"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#4A3B40] mb-1.5">
              Authorized @tkwebsolutions.in Email
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#8B1E3F] absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
                placeholder="name@tkwebsolutions.in"
                className="w-full rounded-xl border border-[#FDE2E7] bg-white pl-10 pr-4 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
              />
            </div>
          </div>

          {mode === "otp" && (
            <button
              type="button"
              onClick={handleRequestOtp}
              disabled={loading}
              className="w-full rounded-xl border border-[#8B1E3F] text-[#8B1E3F] hover:bg-[#FFF1F3] py-2.5 text-xs font-bold transition-colors disabled:opacity-60"
            >
              {otpSent ? "Resend 6-Digit Email OTP" : "Send 6-Digit Email OTP"}
            </button>
          )}

          {(mode === "passcode" || otpSent) && (
            <div>
              <label className="block text-xs font-bold text-[#4A3B40] mb-1.5">
                {mode === "passcode" ? "Emergency Super Admin Passcode" : "6-Digit Email OTP"}
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-[#8B1E3F] absolute left-3.5 top-3" />
                <input
                  type={mode === "passcode" ? "password" : "text"}
                  inputMode={mode === "otp" ? "numeric" : undefined}
                  required
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  placeholder={
                    mode === "passcode" ? "Enter emergency passcode" : "Enter 6-digit OTP"
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white pl-10 pr-4 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#FFF1F3] border border-[#8B1E3F]/30 px-3.5 py-2.5 text-xs font-semibold text-[#6E142C]">
              {error}
            </div>
          )}

          {info && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              {info}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || (mode === "otp" && !otpSent)}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 disabled:opacity-50 text-white py-3 text-sm font-bold shadow-lg shadow-[#8B1E3F]/25 transition-all"
          >
            <Lock className="h-4 w-4" />
            <span>{loading ? "Verifying..." : "Unlock Vault"}</span>
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#FDE2E7] space-y-2">
          <button
            type="button"
            onClick={() => {
              const next = !showEmergencyPasscode;
              setShowEmergencyPasscode(next);
              setMode(next ? "passcode" : "otp");
              setCredential("");
              setError(null);
            }}
            className="w-full flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[#6B5A60] hover:text-[#8B1E3F]"
          >
            <span>{showEmergencyPasscode ? "Back to Email OTP Login" : "Emergency Super Admin Passcode"}</span>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showEmergencyPasscode ? "rotate-180" : ""}`} />
          </button>

          {installEvent && (
            <button
              type="button"
              onClick={() => installEvent.prompt()}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] py-2 text-xs font-bold text-[#6E142C] hover:bg-[#FFE4E8]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install TK Vault PWA App</span>
            </button>
          )}
        </div>

        <p className="text-[11px] text-center text-[#6B5A60] mt-4">
          Non-domain emails are blocked (HTTP 403) • HttpOnly Strict Session
        </p>
      </div>
    </div>
  );
}
