import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { stationWiegung } from "@/lib/services/station";

export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const p = await body(req, z.object({ bruttoG: z.number(), aktion: z.enum(["bestand", "inventur", "pick"]) }));
  return stationWiegung((await params).id, p);
});
