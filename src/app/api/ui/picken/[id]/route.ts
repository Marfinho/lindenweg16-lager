import { api, type Params } from "@/lib/api";
import { FachFehler } from "@/lib/fehler";
import { picklisteLaden } from "@/lib/services/picken";

export const dynamic = "force-dynamic";

/** Nur der lokale Stand, ohne ERP. */
export const GET = api(async (_req, { params }: Params<{ id: string }>) => {
  const l = await picklisteLaden(Number((await params).id));
  if (!l) throw new FachFehler("lager_nicht_gefunden", "Pickliste unbekannt", 404);
  return l;
});
