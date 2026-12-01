import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { syncWorker } from "@/lib/erp/sync";

/** Abgelehnte Buchung: nach Korrektur (ggf. anderer Artikel) erneut senden oder verwerfen. */
export const POST = api(async (req, { params }: Params<{ uuid: string }>) => {
  const { uuid } = await params;
  const p = await body(req, z.object({ aktion: z.enum(["freigeben", "verwerfen"]), artikelId: z.number().int().optional() }));
  if (p.aktion === "freigeben") await syncWorker().dienst.buchungFreigeben(uuid, p.artikelId);
  else await syncWorker().dienst.buchungVerwerfen(uuid);
  return { ok: true };
});
