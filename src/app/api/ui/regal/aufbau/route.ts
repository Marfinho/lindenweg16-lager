import { z } from "zod";
import { api, body } from "@/lib/api";
import { aufbauSpeichern, regalAufbau } from "@/lib/services/regal";
import { liveBus } from "@/lib/station/liveBus";

export const dynamic = "force-dynamic";

const mm = z.number().int().min(0).max(5000);
const Aufbau = z.object({
  sektionen: z
    .array(
      z.object({
        id: z.string(),
        reihenfolge: z.number().int(),
        breiteMm: mm,
        tiefeMm: mm,
        hoeheMm: mm,
        bodenStaerkeMm: mm,
        obenFreiMm: mm,
        boeden: z.array(z.object({ id: z.string().nullish(), hoeheUeberBodenMm: mm, zone: z.string().max(40).nullish() })).max(99),
      }),
    )
    .max(26),
});

export const GET = api(async () => ({ sektionen: await regalAufbau() }));

export const POST = api(async (req) => {
  const r = await aufbauSpeichern(await body(req, Aufbau));
  liveBus().hinweis("Regalaufbau gespeichert", "ok");
  return r;
});
