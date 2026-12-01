import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionErzeugen, sessionGueltig, stationTokenRichtig } from "./lib/auth/session";

/**
 * Zugriff:
 * - /api/station/*: Header X-Station-Token (Wiegestation, Regal-Simulator) oder gültige Session (Tablet).
 * - /station?t=<STATION_TOKEN>: setzt ein Geräte-Cookie (1 Jahr), damit das Tablet ohne Login läuft.
 * - alles andere: Login-Session.
 */
export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const session = req.cookies.get(SESSION_COOKIE)?.value;

  if (pathname.startsWith("/api/station/")) {
    if (stationTokenRichtig(req.headers.get("x-station-token")) || sessionGueltig(session)) return NextResponse.next();
    return NextResponse.json({ code: "rest_forbidden", message: "Station-Token fehlt oder falsch", data: { status: 401 } }, { status: 401 });
  }

  if (pathname === "/station" && searchParams.has("t")) {
    if (stationTokenRichtig(searchParams.get("t"))) {
      const url = req.nextUrl.clone();
      url.searchParams.delete("t");
      const res = NextResponse.redirect(url);
      const s = sessionErzeugen("geraet");
      res.cookies.set(SESSION_COOKIE, s.wert, { httpOnly: true, sameSite: "lax", maxAge: s.maxAge, path: "/" });
      return res;
    }
  }

  if (sessionGueltig(session)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ code: "rest_forbidden", message: "Nicht angemeldet", data: { status: 401 } }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?weiter=${encodeURIComponent(pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!login|api/login|api/health|_next/|favicon|icon|manifest).*)"],
};
