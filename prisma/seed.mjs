/**
 * Beispiel-Regal: IKEA IVAR, 13 Böden (Sektion A: 7, Sektion B: 6), 80 cm breit, 30 cm tief.
 * 48 LEDs pro Boden. Kette A läuft vorwärts über A1..A7, Kette B rückwärts über B1..B6.
 * Werte vor Ort mit /boeden kalibrieren.
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  /** @type {{id:string,sektion:string,ebene:number,ledKette:string,ledStart:number,richtung:number}[]} */
  const boeden = [];
  for (let e = 1; e <= 7; e++) {
    boeden.push({ id: `A${e}`, sektion: "A", ebene: e, ledKette: "A", ledStart: (e - 1) * 48, richtung: 1 });
  }
  for (let e = 1; e <= 6; e++) {
    boeden.push({ id: `B${e}`, sektion: "B", ebene: e, ledKette: "B", ledStart: e * 48 - 1, richtung: -1 });
  }
  for (const b of boeden) {
    await db.boden.upsert({
      where: { id: b.id },
      update: {},
      create: { ...b, laengeMm: 790, hoeheMm: 330, tiefeMm: 300, ledAnzahl: 48, offsetMm: 0, hoeheUeberBodenMm: 100 + (b.ebene - 1) * 350 },
    });
  }
  // IVAR-Seitenteile 226 cm, Böden alle 35 cm (Oberkante), unterster 10 cm über dem Fußboden
  for (const [i, id] of ["A", "B"].entries()) {
    const d = { reihenfolge: i, breiteMm: 790, tiefeMm: 300, hoeheMm: 2260, bodenStaerkeMm: 20, obenFreiMm: 330 };
    await db.sektion.upsert({ where: { id }, update: {}, create: { id, ...d } });
  }
  const typen = [
    { name: "Karton S", breiteMm: 150, hoeheMm: 100, tiefeMm: 250, drehbar: true },
    { name: "Karton M", breiteMm: 200, hoeheMm: 150, tiefeMm: 280, drehbar: true },
    { name: "Karton L", breiteMm: 300, hoeheMm: 250, tiefeMm: 290, drehbar: false },
  ];
  for (const t of typen) await db.behaelterTyp.upsert({ where: { name: t.name }, update: {}, create: t });
  console.log(`Seed: ${boeden.length} Böden, ${typen.length} Behältertypen`);
}

main().finally(() => db.$disconnect());
