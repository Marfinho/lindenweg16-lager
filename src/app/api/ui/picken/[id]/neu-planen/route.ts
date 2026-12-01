import { api, type Params } from "@/lib/api";
import { naechsterSchritt, picklistePlanen } from "@/lib/services/picken";

/** Nach Umlagern/Korrektur: offene Schritte neu planen. */
export const POST = api(async (_req, { params }: Params<{ id: string }>) => {
  const id = Number((await params).id);
  await picklistePlanen(id);
  return naechsterSchritt(id);
});
