import { NextResponse, type NextRequest } from "next/server";
export function middleware(req: NextRequest) {
  const res = NextResponse.next();
  if (!req.cookies.get("pp_uid")) {
    res.cookies.set("pp_uid", crypto.randomUUID(), { httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365, path: "/" });
  }
  return res;
}
export const config = { matcher: ["/((?!_next|favicon.ico).*)"] };
