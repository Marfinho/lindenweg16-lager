import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { stationReferenz } from "@/lib/services/station";

export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const p = await body(
    req,
    z.object({ artikelId: z.number().int().optional(), stueckgewichtG: z.number().positive(), referenzN: z.number().int().positive() }),
  );
  return stationReferenz((await params).id, p);
});
