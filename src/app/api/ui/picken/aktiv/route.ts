import { api } from "@/lib/api";
import { prisma } from "@/lib/db";
import { picklisteLaden } from "@/lib/services/picken";

export const dynamic = "force-dynamic";

/** Die zuletzt gestartete laufende Pickliste (für Tablet und Station). */
export const GET = api(async () => {
  const l = await prisma.pickliste.findFirst({ where: { status: "in_arbeit" }, orderBy: { gestartetAm: "desc" } });
  return { liste: l ? await picklisteLaden(l.id) : null };
});
