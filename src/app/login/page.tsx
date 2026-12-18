"use client";

import React, { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("tarunsinghgunesh@gmail.com");
  const [mode, setMode] = useState<"passcode" | "otp">("passcode");
  const [credential, setCredential] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function parseResponsePayload(res: Response): Promise<{ error?: string; message?: string }> {
    const raw = await res.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw) as { error?: string; message?: string };
    } catch {
      return { error: raw.slice(0, 300) };
    }
  }

  async function handleRequestOtp() {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          mode: "otp_request",
          website_hp: honeypot,
        }),
      });
      const json = await parseResponsePayload(res);
      if (!res.ok) {
        setError(json.error || `Request failed (HTTP ${res.status}).`);
      } else {
        setOtpSent(true);
        setInfo(json.message || "OTP sent to whitelisted founder email.");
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
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          mode: mode === "passcode" ? "passcode" : "otp_verify",
          credential,
          website_hp: honeypot,
        }),
      });
      const json = await parseResponsePayload(res);
      if (!res.ok) {
        setError(json.error || `Authentication failed (HTTP ${res.status}).`);
      } else {
        router.push("/");
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reach login API.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md glass-card rounded-3xl p-7 sm:p-9 shadow-2xl border border-[#FDE2E7]">
        <div className="flex flex-col items-center text-center mb-7">
          <Image
            src="/icon-192.png"
            alt="TK Web Solutions"
            width={64}
            height={64}
            className="h-16 w-16 rounded-2xl shadow-lg border border-[#FDE2E7] mb-4"
          />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-1 text-[11px] font-bold text-[#8B1E3F] mb-2">
            <ShieldCheck className="h-3.5 w-3.5" />
            ZERO-TRUST FOUNDER VAULT
          </span>
          <h1 className="text-2xl font-extrabold text-[#1F171A] tracking-tight">
            TK Super Admin OS
          </h1>
          <p className="text-xs text-[#6B5A60] mt-1">
            vault.tkwebsolutions.in • Tarun Singh
          </p>
        </div>

        {/* Auth Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#FFF1F3] border border-[#FDE2E7] mb-5">
          <button
            type="button"
            onClick={() => {
              setMode("passcode");
              setCredential("");
              setError(null);
            }}
            className={`py-2 rounded-xl text-xs font-bold transition-all ${
              mode === "passcode"
                ? "bg-[#8B1E3F] text-white shadow"
                : "text-[#6E142C] hover:bg-white/60"
            }`}
          >
            Admin Passcode
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("otp");
              setCredential("");
              setError(null);
            }}
            className={`py-2 rounded-xl text-xs font-bold transition-all ${
              mode === "otp"
                ? "bg-[#8B1E3F] text-white shadow"
                : "text-[#6E142C] hover:bg-white/60"
            }`}
          >
            Email OTP
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Anti-bot invisible honeypot */}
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
              Whitelisted Founder Email
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#8B1E3F] absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tarunsinghgunesh@gmail.com"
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
                {mode === "passcode" ? "Founder Passcode" : "6-Digit Email OTP"}
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-[#8B1E3F] absolute left-3.5 top-3" />
                <input
                  type="password"
                  required
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  placeholder={
                    mode === "passcode" ? "Enter founder passcode" : "Enter 6-digit OTP"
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
            <span>{loading ? "Verifying..." : "Unlock Command Center"}</span>
          </button>
        </form>

        <p className="text-[11px] text-center text-[#6B5A60] mt-6">
          Protected by HttpOnly HMAC-SHA256 Session Cookies • Rate Limit 5 tries / 15 min
        </p>
      </div>
    </div>
  );
}
