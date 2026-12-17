import { NextResponse, type NextRequest } from "next/server";

// 1. Optional site password (APP_PASSWORD): HTTP Basic auth on everything except the health check.
//    Recommended once contact enrichment holds people's work emails/phones.
// 2. Writes to /api (enrichment costs credits; edits change shared data) must come from this site's own
//    pages (same Origin) or carry x-admin-token = ADMIN_TOKEN (for scripts / curl).
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const password = process.env.APP_PASSWORD;
  if (password && pathname !== "/api/health") {
    const auth = req.headers.get("authorization") ?? "";
    const [scheme, encoded] = auth.split(" ");
    let ok = false;
    if (scheme === "Basic" && encoded) {
      try { ok = atob(encoded).split(":").slice(1).join(":") === password; } catch { ok = false; }
    }
    if (!ok) return new NextResponse("Authentication required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="PermitPulse"' } });
  }

  if (pathname.startsWith("/api/") && req.method !== "GET" && req.method !== "HEAD") {
    const admin = process.env.ADMIN_TOKEN;
    const hasAdmin = !!admin && req.headers.get("x-admin-token") === admin;
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let sameOrigin = false;
    try { sameOrigin = !!origin && !!host && new URL(origin).host === host; } catch { sameOrigin = false; }
    if (!hasAdmin && !sameOrigin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const res = NextResponse.next();
  if (!req.cookies.get("pp_uid")) {
    res.cookies.set("pp_uid", crypto.randomUUID(), { httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365, path: "/" });
  }
  return res;
}
export const config = { matcher: ["/((?!_next|favicon.ico).*)"] };
