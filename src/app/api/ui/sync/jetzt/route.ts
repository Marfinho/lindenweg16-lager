import { api } from "@/lib/api";
import { syncWorker } from "@/lib/erp/sync";

export const POST = api(async () => ({ ergebnisse: await syncWorker().jetzt() }));
