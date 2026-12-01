import type { Behaelter, BehaelterTyp, Boden, Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { FachFehler } from "../fehler";
import { RESERVIERUNG_MS } from "../domain/konstanten";
import { findePlatz, type Belegung, type Masse, type PlatzErgebnis } from "../domain/platz";

type BehaelterMitTyp = Behaelter & { typ: BehaelterTyp | null };

/** Effektive Maße: eigene Maße überschreiben den Typ. */
export function masseVon(b: BehaelterMitTyp): Masse | null {
  const breite = b.breiteMm ?? b.typ?.breiteMm;
  const hoehe = b.hoeheMm ?? b.typ?.hoeheMm;
  const tiefe = b.tiefeMm ?? b.typ?.tiefeMm;
  if (breite == null || hoehe == null || tiefe == null) return null;
  return { breiteMm: breite, hoeheMm: hoehe, tiefeMm: tiefe, drehbar: b.drehbar ?? b.typ?.drehbar ?? false };
}

/** Breite entlang der Bodenkante, je nach Ausrichtung. */
export function belegteBreite(b: BehaelterMitTyp, gedreht = b.gedreht): number {
  const m = masseVon(b);
  if (!m) return 0;
  return gedreht ? m.tiefeMm : m.breiteMm;
}

/** Alle belegten Bereiche: eingelagerte Behälter und gültige Reservierungen anderer Behälter. */
export async function belegungen(db: PrismaClient, ausserBehaelterId?: string, jetzt = new Date()): Promise<Belegung[]> {
  const alle = await db.behaelter.findMany({
    where: {
      OR: [
        { status: "eingelagert", bodenId: { not: null } },
        { reserviertBis: { gt: jetzt }, reserviertBodenId: { not: null } },
      ],
    },
    include: { typ: true },
  });
  const out: Belegung[] = [];
  for (const b of alle) {
    if (b.id === ausserBehaelterId) continue;
    if (b.status === "eingelagert" && b.bodenId != null && b.startMm != null) {
      out.push({ bodenId: b.bodenId, startMm: b.startMm, breiteMm: belegteBreite(b) });
    }
    if (b.reserviertBis && b.reserviertBis > jetzt && b.reserviertBodenId && b.reserviertStartMm != null) {
      out.push({
        bodenId: b.reserviertBodenId,
        startMm: b.reserviertStartMm,
        breiteMm: belegteBreite(b, b.reserviertGedreht ?? false),
      });
    }
  }
  return out;
}

/** Zone des (ersten) Artikels im Behälter, für die Gleichstandsregel. */
async function zoneFuer(db: PrismaClient, behaelterId: string): Promise<string | null> {
  const i = await db.inhalt.findFirst({ where: { behaelterId }, include: { artikel: true }, orderBy: { menge: "desc" } });
  return i?.artikel.zone ?? null;
}

export type SucheErgebnis =
  | { art: "platz"; behaelterId: string; boden: Boden; startMm: number; gedreht: boolean; breiteMm: number; reserviertBis: Date }
  | { art: "zusammenschieben"; behaelterId: string; boden: Boden; freiMm: number; breiteMm: number }
  | { art: "kein_platz"; behaelterId: string; grund: string }
  | { art: "fehler"; behaelterId: string; grund: string };

/**
 * Best Fit suchen und den Platz für 2 min reservieren.
 * Der bisherige Platz des Behälters (falls eingelagert) zählt als frei, er wird ja umgelagert.
 */
export async function platzSuchen(behaelterId: string, db: PrismaClient = defaultPrisma, jetzt = new Date()): Promise<SucheErgebnis> {
  return db.$transaction(async (tx) => {
    const t = tx as unknown as PrismaClient;
    const b = await t.behaelter.findUnique({ where: { id: behaelterId }, include: { typ: true } });
    if (!b) return { art: "fehler", behaelterId, grund: "Behälter unbekannt" };
    const m = masseVon(b);
    if (!m) return { art: "fehler", behaelterId, grund: "Maße fehlen" };

    const boeden = await t.boden.findMany();
    const bel = await belegungen(t, behaelterId, jetzt);
    const zone = await zoneFuer(t, behaelterId);
    const erg: PlatzErgebnis = findePlatz(m, boeden, bel, zone);

    if (erg.art === "platz") {
      const bis = new Date(jetzt.getTime() + RESERVIERUNG_MS);
      await t.behaelter.update({
        where: { id: behaelterId },
        data: {
          reserviertBis: bis,
          reserviertBodenId: erg.bodenId,
          reserviertStartMm: erg.startMm,
          reserviertGedreht: erg.gedreht,
          status: b.status === "eingelagert" ? b.status : "reserviert",
        },
      });
      const boden = boeden.find((x) => x.id === erg.bodenId)!;
      return { art: "platz", behaelterId, boden, startMm: erg.startMm, gedreht: erg.gedreht, breiteMm: erg.breiteMm, reserviertBis: bis };
    }
    if (erg.art === "zusammenschieben") {
      const boden = boeden.find((x) => x.id === erg.bodenId)!;
      return { art: "zusammenschieben", behaelterId, boden, freiMm: erg.freiMm, breiteMm: erg.breiteMm };
    }
    return { art: "kein_platz", behaelterId, grund: erg.grund };
  });
}

/** Reservierung übernehmen: Behälter steht jetzt auf dem reservierten Platz. Liefert betroffene Artikel-IDs. */
export async function platzBestaetigen(behaelterId: string, db: PrismaClient = defaultPrisma, jetzt = new Date()) {
  const b = await db.behaelter.findUnique({ where: { id: behaelterId }, include: { inhalt: true } });
  if (!b) throw new FachFehler("lager_nicht_gefunden", "Behälter unbekannt", 404);
  if (!b.reserviertBodenId || b.reserviertStartMm == null || !b.reserviertBis || b.reserviertBis <= jetzt) {
    throw new FachFehler("reservierung_abgelaufen", "Keine gültige Reservierung", 409);
  }
  const neu = await db.behaelter.update({
    where: { id: behaelterId },
    data: {
      bodenId: b.reserviertBodenId,
      startMm: b.reserviertStartMm,
      gedreht: b.reserviertGedreht ?? false,
      status: "eingelagert",
      reserviertBis: null,
      reserviertBodenId: null,
      reserviertStartMm: null,
      reserviertGedreht: null,
    },
  });
  await ortGeaendert(db, b.inhalt.map((i) => i.artikelId), jetzt);
  return neu;
}

/** Reservierung verwerfen (Abbruch). */
export async function platzFreigeben(behaelterId: string, db: PrismaClient = defaultPrisma) {
  const b = await db.behaelter.findUnique({ where: { id: behaelterId } });
  if (!b) throw new FachFehler("lager_nicht_gefunden", "Behälter unbekannt", 404);
  return db.behaelter.update({
    where: { id: behaelterId },
    data: {
      reserviertBis: null,
      reserviertBodenId: null,
      reserviertStartMm: null,
      reserviertGedreht: null,
      status: b.status === "reserviert" ? (b.bodenId ? "eingelagert" : "neu") : b.status,
    },
  });
}

/** Verfallene Reservierungen aufräumen. Liefert die IDs, damit die LEDs ausgeschaltet werden können. */
export async function reservierungenAblaufen(db: PrismaClient = defaultPrisma, jetzt = new Date()): Promise<string[]> {
  const alt = await db.behaelter.findMany({ where: { reserviertBis: { lte: jetzt } }, select: { id: true } });
  for (const { id } of alt) await platzFreigeben(id, db);
  return alt.map((a) => a.id);
}

/** Merkt Artikel für den nächsten Push von "orte" vor. */
export async function ortGeaendert(db: PrismaClient | Prisma.TransactionClient, artikelIds: number[], jetzt = new Date()) {
  for (const artikelId of new Set(artikelIds)) {
    await db.ortGeaendert.upsert({ where: { artikelId }, create: { artikelId, seit: jetzt }, update: { seit: jetzt } });
  }
}
