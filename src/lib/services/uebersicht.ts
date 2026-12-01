import type { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { FachFehler } from "../fehler";
import { behaelterJson, behaelterLaden, orteVonArtikel, platzText } from "./lager";
import { LED, ledBehaelter } from "./leds";
import { belegteBreite, masseVon } from "./platzvergabe";
import { ZEIGEN_S } from "../domain/konstanten";

/** Regalbild: alle Böden mit ihren Behältern (maßstäblich in mm). */
export async function regalBild(db: PrismaClient = defaultPrisma) {
  const boeden = await db.boden.findMany({ orderBy: [{ sektion: "asc" }, { ebene: "desc" }] });
  const beh = await db.behaelter.findMany({
    where: { OR: [{ status: "eingelagert" }, { reserviertBodenId: { not: null } }] },
    include: { typ: true, inhalt: { include: { artikel: true } } },
  });
  const sektionen = [...new Set(boeden.map((b) => b.sektion))];
  return sektionen.map((s) => ({
    sektion: s,
    boeden: boeden
      .filter((b) => b.sektion === s)
      .map((b) => ({
        id: b.id,
        ebene: b.ebene,
        laengeMm: b.laengeMm,
        hoeheMm: b.hoeheMm,
        zone: b.zone,
        behaelter: beh
          .flatMap((x) => {
            const out = [];
            if (x.status === "eingelagert" && x.bodenId === b.id && x.startMm != null) {
              out.push({ id: x.id, startMm: x.startMm, breiteMm: belegteBreite(x), hoeheMm: masseVon(x)?.hoeheMm ?? 0, reserviert: false });
            }
            if (x.reserviertBodenId === b.id && x.reserviertStartMm != null) {
              out.push({ id: x.id, startMm: x.reserviertStartMm, breiteMm: belegteBreite(x, x.reserviertGedreht ?? false), hoeheMm: masseVon(x)?.hoeheMm ?? 0, reserviert: true });
            }
            return out.map((o) => ({ ...o, inhalt: x.inhalt.map((i) => ({ sku: i.artikel.sku, name: i.artikel.name, menge: i.menge })) }));
          })
          .sort((a, c) => a.startMm - c.startMm),
      })),
  }));
}

/** Suche nach SKU, Name oder Behälter-ID. */
export async function suche(q: string, db: PrismaClient = defaultPrisma) {
  const t = q.trim();
  if (t.length < 2) return { artikel: [], behaelter: [] };
  const artikel = await db.artikel.findMany({
    where: { OR: [{ sku: { contains: t } }, { name: { contains: t } }] },
    orderBy: [{ lagergefuehrt: "desc" }, { sku: "asc" }],
    take: 20,
  });
  const mitOrten = await Promise.all(
    artikel.map(async (a) => {
      const orte = await orteVonArtikel(a.id, db);
      return {
        id: a.id,
        sku: a.sku,
        name: a.name,
        typ: a.typ,
        lagergefuehrt: a.lagergefuehrt,
        aktiv: a.aktiv,
        menge: orte.reduce((s, o) => s + o.menge, 0),
        orte: orte.map((o) => ({ behaelterId: o.behaelterId, platz: platzText(o.boden.id, o.startMm), menge: o.menge })),
      };
    }),
  );
  const behaelter = await db.behaelter.findMany({ where: { id: { contains: t.toUpperCase() } }, take: 10, orderBy: { id: "asc" } });
  return {
    artikel: mitOrten,
    behaelter: behaelter.map((b) => ({ id: b.id, status: b.status, platz: b.bodenId && b.startMm != null ? platzText(b.bodenId, b.startMm) : null })),
  };
}

/** /zeigen: LED blau für 60 s am Behälter bzw. an allen Behältern eines Artikels. */
export async function zeigen(p: { sku?: string; behaelter?: string }, db: PrismaClient = defaultPrisma) {
  if (p.behaelter) {
    const b = await behaelterLaden(p.behaelter, db);
    if (!b) throw new FachFehler("lager_nicht_gefunden", `Behälter ${p.behaelter} unbekannt`, 404);
    const an = await ledBehaelter(LED.zeigen(b.id), b.id, { farbe: "blau", modus: "an", dauerS: ZEIGEN_S, prio: 4 }, db);
    const j = behaelterJson(b);
    return { titel: b.id, orte: j.platz ? [{ behaelterId: b.id, platz: j.platz.text, menge: j.inhalt.reduce((s, i) => s + i.menge, 0), inhalt: j.inhalt }] : [], leuchtet: an };
  }
  if (p.sku) {
    const a = await db.artikel.findUnique({ where: { sku: p.sku } });
    if (!a) throw new FachFehler("lager_nicht_gefunden", `SKU ${p.sku} unbekannt`, 404);
    const orte = await orteVonArtikel(a.id, db);
    for (const o of orte) await ledBehaelter(LED.zeigen(o.behaelterId), o.behaelterId, { farbe: "blau", modus: "an", dauerS: ZEIGEN_S, prio: 4 }, db);
    return {
      titel: `${a.sku} · ${a.name}`,
      orte: orte.map((o) => ({ behaelterId: o.behaelterId, platz: platzText(o.boden.id, o.startMm), menge: o.menge, inhalt: [] })),
      leuchtet: orte.length > 0,
    };
  }
  throw new FachFehler("lager_ungueltig", "sku oder behaelter angeben");
}

/** Inventur-Übersicht: alle Behälter mit Inhalt, letzter Zählung und Abweichung. */
export async function inventurListe(db: PrismaClient = defaultPrisma) {
  const beh = await db.behaelter.findMany({
    where: { status: { not: "entnommen" } },
    include: { inhalt: { include: { artikel: true } } },
    orderBy: [{ bodenId: "asc" }, { startMm: "asc" }],
  });
  const zaehl = await db.zaehlung.findMany({ orderBy: { zeit: "desc" } });
  return beh.map((b) => ({
    id: b.id,
    status: b.status,
    platz: b.bodenId && b.startMm != null ? platzText(b.bodenId, b.startMm) : null,
    inhalt: b.inhalt.map((i) => {
      const z = zaehl.find((x) => x.behaelterId === b.id && x.artikelId === i.artikelId);
      return {
        artikelId: i.artikelId,
        sku: i.artikel.sku,
        name: i.artikel.name,
        menge: i.menge,
        letzteZaehlung: z ? z.zeit.toISOString() : null,
        abweichung: z ? z.mengeNachher - z.mengeVorher : null,
      };
    }),
  }));
}
