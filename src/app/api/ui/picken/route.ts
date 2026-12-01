import { api } from "@/lib/api";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Bekannte Picklisten (offen, laufend, zuletzt abgeschlossen). */
export const GET = api(async () => {
  const listen = await prisma.pickliste.findMany({
    where: { OR: [{ status: { in: ["offen", "in_arbeit"] } }, { abgeschlossenAm: { gte: new Date(Date.now() - 3 * 86_400_000) } }] },
    include: { positionen: true },
    orderBy: [{ status: "asc" }, { erstellt: "desc" }],
    take: 50,
  });
  return {
    picklisten: listen.map((l) => ({
      id: l.id,
      typ: l.typ,
      status: l.status,
      bestellungen: JSON.parse(l.bestellungen),
      positionen: l.positionen.length,
      teile: l.positionen.reduce((s, p) => s + p.mengeSoll, 0),
      erstellt: l.erstellt.toISOString(),
      ergebnisGesendet: l.ergebnisGesendet?.toISOString() ?? null,
    })),
  };
});
