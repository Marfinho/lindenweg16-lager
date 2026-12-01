import { api, type Params } from "@/lib/api";
import { syncWorker } from "@/lib/erp/sync";
import { FachFehler } from "@/lib/fehler";
import { picklisteLaden } from "@/lib/services/picken";

/** Beim Öffnen von /picken/{id}: genau diese Liste aus dem ERP holen (ETag). Ohne ERP: Cache. */
export const POST = api(async (_req, { params }: Params<{ id: string }>) => {
  const id = Number((await params).id);
  const r = await syncWorker().dienst.picklisteHolen(id);
  const l = await picklisteLaden(id);
  if (!l) throw new FachFehler("lager_nicht_gefunden", r.hinweis ?? "Pickliste unbekannt", 404);
  return { ...l, hinweis: r.hinweis };
});
