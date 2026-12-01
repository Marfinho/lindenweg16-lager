import { api, type Params } from "@/lib/api";
import { syncWorker } from "@/lib/erp/sync";
import { liveBus } from "@/lib/station/liveBus";
import { picklisteStarten } from "@/lib/services/picken";

/**
 * Picken starten: lokal sofort planen und LEDs setzen, Status "in_arbeit" ans ERP im Hintergrund.
 * Meldet das ERP "storniert", wird abgebrochen und die Ansicht per SSE informiert.
 */
export const POST = api(async (_req, { params }: Params<{ id: string }>) => {
  const id = Number((await params).id);
  const liste = await picklisteStarten(id);
  void syncWorker()
    .dienst.picklisteStatusMelden(id, "in_arbeit")
    .then((r) => {
      if (r.storniert) liveBus().hinweis(`Pickliste ${id} wurde im ERP storniert`, "fehler");
      else if (r.hinweis) liveBus().hinweis(r.hinweis, "warnung");
      liveBus().pick(id);
    })
    .catch(() => {});
  return liste;
});
