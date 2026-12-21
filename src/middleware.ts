import { NextRequest, NextResponse } from "next/server";
import { canAccessRoute } from "@/lib/rbac";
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

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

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

  // Enforce Role-Based Access Control on protected pages
  if (!pathname.startsWith("/api/") && !canAccessRoute(session.role, pathname)) {
    return attachNoIndex(NextResponse.redirect(new URL("/", request.url)));
  }

  return attachNoIndex(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
