import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { prisma } from "@/lib/db";
import { FachFehler } from "@/lib/fehler";
import { ledBus } from "@/lib/mqtt/client";
import { ledAus, ledBoden } from "@/lib/services/leds";

/** Kalibrierung: einzelne LED testen (led/test) oder den ganzen Boden kurz anzeigen. */
export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const id = (await params).id;
  const boden = await prisma.boden.findUnique({ where: { id } });
  if (!boden) throw new FachFehler("lager_nicht_gefunden", `Boden ${id} unbekannt`, 404);
  const p = await body(req, z.object({ index: z.number().int().min(0).optional(), boden: z.boolean().optional(), aus: z.boolean().optional() }));
  if (p.aus) {
    ledAus(`kalib:${id}`);
    return { ok: true };
  }
  if (p.index != null) {
    ledBus().test(boden.ledKette, p.index);
    return { ok: true, kette: boden.ledKette, index: p.index };
  }
  const b = ledBoden(`kalib:${id}`, boden, { farbe: "gelb", modus: "an", dauerS: 20, prio: 5 });
  return { ok: true, ...b };
});
