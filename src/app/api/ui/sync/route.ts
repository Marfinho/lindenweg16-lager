import { api } from "@/lib/api";
import { prisma } from "@/lib/db";
import { syncWorker } from "@/lib/erp/sync";

export const dynamic = "force-dynamic";

export const GET = api(async () => {
  const w = syncWorker();
  const status = await w.dienst.status();
  const warteschlange = await w.dienst.warteschlange();
  const fehlerhaft = await prisma.buchung.findMany({ where: { gesendetAm: null, fehlerCode: { not: null } }, orderBy: { zeit: "desc" }, take: 50 });
  const letzte = await prisma.buchung.findMany({ orderBy: { zeit: "desc" }, take: 20 });
  return {
    konfiguriert: w.dienst.client.konfiguriert,
    status,
    warteschlange,
    fehlerhaft,
    letzte,
    protokoll: w.protokoll.slice(0, 20),
    drossel: { wartezeitMs: w.dienst.client.drossel.wartezeit(), wartend: w.dienst.client.drossel.wartend, anfragen: w.dienst.client.anfragen },
  };
});
