import { prisma } from "@/lib/db";

/** Alle Tabellen leeren. */
export async function leeren() {
  const tabellen = ["PickSchritt", "PickPosition", "Pickliste", "Zaehlung", "Inhalt", "Behaelter", "BehaelterTyp", "Boden", "Buchung", "Artikel", "OrtGeaendert", "SyncStatus", "Zaehler", "Sektion"];
  for (const t of tabellen) await prisma.$executeRawUnsafe(`DELETE FROM "${t}"`);
}

export async function boden(id: string, over: Partial<Parameters<typeof prisma.boden.create>[0]["data"]> = {}) {
  return prisma.boden.create({
    data: {
      id,
      sektion: id[0],
      ebene: Number(id.slice(1)),
      laengeMm: 800,
      hoeheMm: 300,
      tiefeMm: 300,
      ledKette: "A",
      ledStart: 0,
      ledAnzahl: 48,
      offsetMm: 0,
      richtung: 1,
      ...over,
    },
  });
}

export async function artikel(id: number, sku: string, over: Record<string, unknown> = {}) {
  return prisma.artikel.create({ data: { id, sku, name: sku, typ: "fertig", aktualisiert: new Date(), ...over } });
}

export async function behaelter(id: string, over: Record<string, unknown> = {}) {
  return prisma.behaelter.create({ data: { id, breiteMm: 200, hoeheMm: 150, tiefeMm: 250, taraG: 100, ...over } });
}
