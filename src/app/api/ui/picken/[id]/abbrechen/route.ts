import { api, type Params } from "@/lib/api";
import { syncWorker } from "@/lib/erp/sync";
import { picklisteAbbrechen, picklisteLaden } from "@/lib/services/picken";

export const POST = api(async (_req, { params }: Params<{ id: string }>) => {
  const id = Number((await params).id);
  await picklisteAbbrechen(id);
  void syncWorker().dienst.picklisteStatusMelden(id, "offen").catch(() => {});
  return picklisteLaden(id);
});
