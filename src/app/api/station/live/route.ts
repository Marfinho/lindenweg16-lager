import { z } from "zod";
import { api, body } from "@/lib/api";
import { liveBus } from "@/lib/station/liveBus";

/** Live-Zustand der Station (alle 500 ms und bei jedem Wechsel). Nur im Speicher. */
export const POST = api(async (req) => {
  const p = await body(
    req,
    z.object({ zustand: z.string().max(40), gewichtG: z.number(), stabil: z.boolean(), behaelterId: z.string().max(40).nullish() }),
  );
  liveBus().station({ zustand: p.zustand, gewichtG: p.gewichtG, stabil: p.stabil, behaelterId: p.behaelterId ?? null });
  return { ok: true };
});
