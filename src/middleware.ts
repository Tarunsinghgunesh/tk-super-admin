import { NextRequest, NextResponse } from "next/server";
import { canAccessRoute, resolveAuthorizedMemberByEmail } from "@/lib/rbac";
import { SESSION_COOKIE_NAME, verifySessionTokenEdge } from "@/lib/session-edge";

const PUBLIC_PATHS = [
  "/login",
  "/manifest.json",
  "/sw.js",
  "/icon-192.png",
  "/icon-512.png",
];

const PUBLIC_PREFIXES = [
  "/api/auth/",
  "/api/public/",
  "/api/webhooks/",
  "/r/",
  "/images/",
  "/_next/",
];

function attachNoIndex(res: NextResponse): NextResponse {
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}

async function checkEdgeAccessEnabled(email: string, role: string): Promise<boolean> {
  if (role === "super_admin") return true;
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) return true;

  const member = resolveAuthorizedMemberByEmail(email);
  if (!member) return false;

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/app_settings?id=eq.default&select=team_access_controls`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
        cache: "no-store",
      }
    );
    if (!res.ok) return true;
    const rows = (await res.json()) as Array<{
      team_access_controls?: Record<
        string,
        { enabled?: boolean; otpLocked?: boolean; lockedUntil?: string | null }
      >;
    }>;
    const controls = rows?.[0]?.team_access_controls;
    const entry = controls?.[member.id];
    if (!entry) return true;
    if (entry.enabled === false) return false;
    if (entry.otpLocked) {
      const until = entry.lockedUntil ? Date.parse(entry.lockedUntil) : 0;
      if (!until || until > Date.now()) return false;
    }
    return true;
  } catch {
    return true;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  if (pathname === "/login") {
    if (searchParams.get("blocked") !== "1") {
      const existingToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
      const existingSession = await verifySessionTokenEdge(existingToken);
      if (existingSession) {
        const stillEnabled = await checkEdgeAccessEnabled(
          existingSession.email,
          existingSession.role
        );
        if (stillEnabled) {
          const nextParam = searchParams.get("next") || "/";
          const safeNext =
            nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
          return attachNoIndex(NextResponse.redirect(new URL(safeNext, request.url)));
        }
      }
    }
    return attachNoIndex(NextResponse.next());
  }

  if (
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  ) {
    return attachNoIndex(NextResponse.next());
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionTokenEdge(token);

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return attachNoIndex(
        NextResponse.json(
          { error: "Unauthorized: @tkwebsolutions.in session required." },
          { status: 401 }
        )
      );
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname);
    }
    return attachNoIndex(NextResponse.redirect(loginUrl));
  }

  const stillEnabled = await checkEdgeAccessEnabled(session.email, session.role);
  if (!stillEnabled) {
    if (pathname.startsWith("/api/")) {
      return attachNoIndex(
        NextResponse.json(
          { error: "403 Forbidden: Your Vault access is disabled or OTP-locked by Super Admin." },
          { status: 403 }
        )
      );
    }
    const blockedUrl = new URL("/login", request.url);
    blockedUrl.searchParams.set("blocked", "1");
    const res = NextResponse.redirect(blockedUrl);
    res.cookies.delete(SESSION_COOKIE_NAME);
    return attachNoIndex(res);
  }

  // Enforce Role-Based Access Control on protected pages
  if (!pathname.startsWith("/api/") && !canAccessRoute(session.role, pathname)) {
    return attachNoIndex(NextResponse.redirect(new URL("/", request.url)));
  }

  return attachNoIndex(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
