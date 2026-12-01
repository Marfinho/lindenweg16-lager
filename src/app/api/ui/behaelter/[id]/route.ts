import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { prisma } from "@/lib/db";
import { FachFehler } from "@/lib/fehler";
import { behaelterJson, behaelterLaden } from "@/lib/services/lager";
import { BEHAELTER_ID } from "@/lib/services/station";
import { liveBus } from "@/lib/station/liveBus";

export const dynamic = "force-dynamic";

export const GET = api(async (_req, { params }: Params<{ id: string }>) => {
  const id = decodeURIComponent((await params).id).toUpperCase();
  const b = await behaelterLaden(id);
  if (!b) throw new FachFehler("lager_nicht_gefunden", `Behälter ${id} unbekannt`, 404);
  return behaelterJson(b);
});

const Daten = z.object({
  typId: z.number().int().nullable().optional(),
  breiteMm: z.number().int().positive().nullable().optional(),
  hoeheMm: z.number().int().positive().nullable().optional(),
  tiefeMm: z.number().int().positive().nullable().optional(),
  drehbar: z.boolean().nullable().optional(),
  taraG: z.number().min(0).nullable().optional(),
  status: z.enum(["neu", "eingelagert", "entnommen"]).optional(),
});

/** Anlegen oder Stammdaten ändern. Status "entnommen" nimmt den Behälter aus dem Regal. */
export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const id = decodeURIComponent((await params).id).toUpperCase();
  if (!BEHAELTER_ID.test(id)) throw new FachFehler("lager_ungueltig", "Behälter-ID muss L16-B-000000 sein");
  const d = await body(req, Daten);
  const daten = { ...d, ...(d.status === "entnommen" ? { bodenId: null, startMm: null } : {}) };
  await prisma.behaelter.upsert({ where: { id }, create: { id, ...daten }, update: daten });
  liveBus().behaelter(id);
  return behaelterJson((await behaelterLaden(id))!);
});
