import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { behaelterJson, behaelterLaden, mengeSetzen } from "@/lib/services/lager";
import { liveBus } from "@/lib/station/liveBus";

/** Menge manuell setzen: bestand (zugang/entnahme), inventur oder korrektur. */
export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const id = (await params).id;
  const p = await body(req, z.object({ artikelId: z.number().int(), menge: z.number().int().min(0), art: z.enum(["bestand", "inventur", "korrektur"]) }));
  const r = await mengeSetzen({ behaelterId: id, ...p, quelle: "ui" });
  liveBus().behaelter(id);
  return { ...r, behaelter: behaelterJson((await behaelterLaden(id))!) };
});
