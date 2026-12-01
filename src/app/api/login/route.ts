import { NextResponse } from "next/server";
import { z } from "zod";
import { api, body } from "@/lib/api";
import { passwortRichtig, SESSION_COOKIE, sessionErzeugen } from "@/lib/auth/session";

// Einfache Bremse gegen Durchprobieren
let fehlversuche = 0;
let gesperrtBis = 0;

export const POST = api(async (req) => {
  if (Date.now() < gesperrtBis) {
    return NextResponse.json({ code: "lager_zu_schnell", message: "Zu viele Versuche", data: { status: 429 } }, { status: 429 });
  }
  const { passwort } = await body(req, z.object({ passwort: z.string() }));
  if (!passwortRichtig(passwort)) {
    fehlversuche++;
    if (fehlversuche >= 5) {
      gesperrtBis = Date.now() + 60_000;
      fehlversuche = 0;
    }
    return NextResponse.json({ code: "rest_forbidden", message: "Passwort falsch", data: { status: 401 } }, { status: 401 });
  }
  fehlversuche = 0;
  const s = sessionErzeugen("login");
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, s.wert, { httpOnly: true, sameSite: "lax", maxAge: s.maxAge, path: "/" });
  return res;
});

export const DELETE = api(async () => {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
