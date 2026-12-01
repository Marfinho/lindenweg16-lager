import { api } from "@/lib/api";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Artikelsuche für Zuordnungen (nur lagergeführte, aktive). */
export const GET = api(async (req) => {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  const artikel = await prisma.artikel.findMany({
    where: { lagergefuehrt: true, ...(q ? { OR: [{ sku: { contains: q } }, { name: { contains: q } }] } : {}) },
    orderBy: [{ aktiv: "desc" }, { sku: "asc" }],
    take: 30,
  });
  return { artikel: artikel.map((a) => ({ id: a.id, sku: a.sku, name: a.name, typ: a.typ, aktiv: a.aktiv, zone: a.zone })) };
});
