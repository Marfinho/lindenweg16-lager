import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { stationTara } from "@/lib/services/station";

export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const { taraG } = await body(req, z.object({ taraG: z.number().min(0) }));
  return stationTara((await params).id, taraG);
});
