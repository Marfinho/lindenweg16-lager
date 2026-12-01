import { z } from "zod";
import { api, body } from "@/lib/api";
import { ErpFehler } from "@/lib/erp/client";
import { syncWorker } from "@/lib/erp/sync";
import { FachFehler } from "@/lib/fehler";
import { etikettenDrucken } from "@/lib/services/etiketten";

export const POST = api(async (req) => {
  const p = await body(req, z.object({ ids: z.array(z.string()).min(1).max(200), druckerId: z.string().max(40).optional() }));
  try {
    return { jobs: await etikettenDrucken(p.ids, syncWorker().dienst.client, p.druckerId) };
  } catch (e) {
    if (e instanceof ErpFehler) throw new FachFehler("druck_fehler", `Druckauftrag nicht angenommen: ${e.message}`, 502);
    throw e;
  }
});
