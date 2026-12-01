import { z } from "zod";
import { api, body } from "@/lib/api";
import { stationPlatzBestaetigen } from "@/lib/services/station";

export const POST = api(async (req) => {
  const { behaelterId } = await body(req, z.object({ behaelterId: z.string() }));
  return stationPlatzBestaetigen(behaelterId);
});
