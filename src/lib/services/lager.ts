import { randomUUID } from "node:crypto";
import type { Boden, Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { FachFehler } from "../fehler";
import { masseVon, ortGeaendert } from "./platzvergabe";

export type Db = PrismaClient | Prisma.TransactionClient;
export type BuchungsArt = "zugang" | "entnahme" | "kommission" | "inventur" | "korrektur";

export function platzText(bodenId: string, startMm: number) {
  return `${bodenId} · ${startMm} mm`;
}

/** Legt eine Buchung an und merkt den Artikel für den nächsten "orte"-Push vor. */
export async function buchen(
  db: Db,
  b: { artikelId: number; mengeDelta: number; art: BuchungsArt; behaelterId?: string | null; picklisteId?: number | null; orderId?: number | null; quelle: string },
  jetzt = new Date(),
) {
  const buchung = await db.buchung.create({
    data: {
      uuid: randomUUID(),
      zeit: jetzt,
      artikelId: b.artikelId,
      mengeDelta: b.mengeDelta,
      art: b.art,
      behaelterId: b.behaelterId ?? null,
      picklisteId: b.picklisteId ?? null,
      orderId: b.orderId ?? null,
      quelle: b.quelle,
    },
  });
  await ortGeaendert(db, [b.artikelId], jetzt);
  return buchung;
}

/**
 * Neue Menge eines Artikels in einem Behälter setzen und die Differenz buchen.
 * art "bestand": Differenz als zugang/entnahme. "inventur"/"korrektur": Differenz mit dieser Art.
 * Jede Zählung wird für die Inventur-Übersicht protokolliert.
 */
export async function mengeSetzen(
  p: { behaelterId: string; artikelId: number; menge: number; art: "bestand" | "inventur" | "korrektur"; quelle: string },
  db: PrismaClient = defaultPrisma,
  jetzt = new Date(),
) {
  if (!Number.isInteger(p.menge) || p.menge < 0) throw new FachFehler("lager_ungueltig", "Menge muss eine ganze Zahl >= 0 sein");
  return db.$transaction(async (tx) => {
    const beh = await tx.behaelter.findUnique({ where: { id: p.behaelterId } });
    if (!beh) throw new FachFehler("lager_nicht_gefunden", "Behälter unbekannt", 404);
    const art = await tx.artikel.findUnique({ where: { id: p.artikelId } });
    if (!art) throw new FachFehler("lager_nicht_gefunden", `Artikel ${p.artikelId} unbekannt`, 404);
    const vorher = (await tx.inhalt.findUnique({ where: { behaelterId_artikelId: { behaelterId: p.behaelterId, artikelId: p.artikelId } } }))?.menge ?? 0;
    await tx.inhalt.upsert({
      where: { behaelterId_artikelId: { behaelterId: p.behaelterId, artikelId: p.artikelId } },
      create: { behaelterId: p.behaelterId, artikelId: p.artikelId, menge: p.menge },
      update: { menge: p.menge },
    });
    await tx.zaehlung.create({
      data: { behaelterId: p.behaelterId, artikelId: p.artikelId, zeit: jetzt, mengeVorher: vorher, mengeNachher: p.menge, quelle: p.quelle },
    });
    const delta = p.menge - vorher;
    let buchung = null;
    if (delta !== 0) {
      const bart: BuchungsArt = p.art === "bestand" ? (delta > 0 ? "zugang" : "entnahme") : p.art;
      buchung = await buchen(tx, { artikelId: p.artikelId, mengeDelta: delta, art: bart, behaelterId: p.behaelterId, quelle: p.quelle }, jetzt);
    } else {
      await ortGeaendert(tx, [p.artikelId], jetzt);
    }
    return { vorher, nachher: p.menge, delta, buchung };
  });
}

/** Artikel einem Behälter zuordnen (Inhalt mit Menge 0 anlegen, falls noch nicht vorhanden). */
export async function artikelZuordnen(behaelterId: string, artikelId: number, db: PrismaClient = defaultPrisma) {
  const art = await db.artikel.findUnique({ where: { id: artikelId } });
  if (!art) throw new FachFehler("lager_nicht_gefunden", `Artikel ${artikelId} unbekannt`, 404);
  const beh = await db.behaelter.findUnique({ where: { id: behaelterId } });
  if (!beh) throw new FachFehler("lager_nicht_gefunden", "Behälter unbekannt", 404);
  return db.inhalt.upsert({
    where: { behaelterId_artikelId: { behaelterId, artikelId } },
    create: { behaelterId, artikelId, menge: 0 },
    update: {},
  });
}

/** Artikel aus einem Behälter entfernen (nur bei Menge 0). */
export async function artikelEntfernen(behaelterId: string, artikelId: number, db: PrismaClient = defaultPrisma) {
  const i = await db.inhalt.findUnique({ where: { behaelterId_artikelId: { behaelterId, artikelId } } });
  if (!i) return;
  if (i.menge !== 0) throw new FachFehler("lager_ungueltig", "Erst Menge auf 0 setzen");
  await db.inhalt.delete({ where: { id: i.id } });
}

/** Behälter vollständig laden, inkl. Maße, Platz und Inhalt. */
export async function behaelterLaden(id: string, db: PrismaClient = defaultPrisma) {
  const b = await db.behaelter.findUnique({
    where: { id },
    include: { typ: true, boden: true, inhalt: { include: { artikel: true }, orderBy: { id: "asc" } } },
  });
  if (!b) return null;
  const letzteZaehlung = await db.zaehlung.findFirst({ where: { behaelterId: id }, orderBy: { zeit: "desc" } });
  return { ...b, masse: masseVon(b), letzteZaehlung };
}

export type BehaelterVoll = NonNullable<Awaited<ReturnType<typeof behaelterLaden>>>;

/** Behälter als JSON für API und UI. */
export function behaelterJson(b: BehaelterVoll) {
  return {
    id: b.id,
    status: b.status,
    typ: b.typ ? { id: b.typ.id, name: b.typ.name } : null,
    masse: b.masse,
    gedreht: b.gedreht,
    taraG: b.taraG,
    platz: b.boden && b.startMm != null ? { boden: b.boden.id, startMm: b.startMm, text: platzText(b.boden.id, b.startMm) } : null,
    reservierung:
      b.reserviertBis && b.reserviertBodenId && b.reserviertStartMm != null
        ? { boden: b.reserviertBodenId, startMm: b.reserviertStartMm, bis: b.reserviertBis.toISOString(), text: platzText(b.reserviertBodenId, b.reserviertStartMm) }
        : null,
    inhalt: b.inhalt.map((i) => ({
      artikelId: i.artikelId,
      sku: i.artikel.sku,
      name: i.artikel.name,
      menge: i.menge,
      stueckgewichtG: i.stueckgewichtG,
      referenzN: i.referenzN,
    })),
    letzteZaehlung: b.letzteZaehlung
      ? { zeit: b.letzteZaehlung.zeit.toISOString(), vorher: b.letzteZaehlung.mengeVorher, nachher: b.letzteZaehlung.mengeNachher }
      : null,
  };
}

/** Wo liegt ein Artikel? Eingelagerte Behälter mit Menge, nach Laufweg sortiert. */
export async function orteVonArtikel(artikelId: number, db: Db = defaultPrisma) {
  const inh = await db.inhalt.findMany({
    where: { artikelId, behaelter: { status: "eingelagert", bodenId: { not: null } } },
    include: { behaelter: { include: { boden: true } } },
  });
  return inh
    .filter((i) => i.behaelter.boden && i.behaelter.startMm != null)
    .map((i) => ({ behaelterId: i.behaelterId, boden: i.behaelter.boden as Boden, startMm: i.behaelter.startMm as number, menge: i.menge }))
    .sort((a, b) => laufweg(a.boden, a.startMm, b.boden, b.startMm));
}

/** Sortierung nach Laufweg: Sektion, Ebene, Position auf dem Boden. */
export function laufweg(a: { sektion: string; ebene: number }, aStart: number, b: { sektion: string; ebene: number }, bStart: number) {
  return a.sektion.localeCompare(b.sektion) || a.ebene - b.ebene || aStart - bStart;
}
