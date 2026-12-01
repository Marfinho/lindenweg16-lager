import { z } from "zod";
import { NextResponse } from "next/server";
import { api, body } from "@/lib/api";
import { befehlQueue } from "@/lib/station/befehlQueue";

export const dynamic = "force-dynamic";

/** Long-Poll der Station (25 s). 204 = nichts zu tun. */
export const GET = api(async (req) => {
  const e = await befehlQueue().abholen(25_000, req.signal);
  if (!e) return new NextResponse(null, { status: 204 });
  return { befehl: e.befehl, ...(e.daten ?? {}) };
});

/** Tablet/Handy schickt einen Befehl an die Station. */
export const POST = api(async (req) => {
  const p = await body(req, z.object({ befehl: z.enum(["ok", "abbruch", "tara"]) }));
  befehlQueue().senden(p.befehl);
  return { ok: true };
});
