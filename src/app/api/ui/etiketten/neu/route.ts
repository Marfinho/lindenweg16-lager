import { z } from "zod";
import { api, body } from "@/lib/api";
import { neueBehaelter } from "@/lib/services/etiketten";

export const POST = api(async (req) => {
  const p = await body(req, z.object({ anzahl: z.number().int().min(1).max(200), artikelId: z.number().int().nullish(), typId: z.number().int().nullish() }));
  return { ids: await neueBehaelter(p.anzahl, { artikelId: p.artikelId, typId: p.typId }) };
});
