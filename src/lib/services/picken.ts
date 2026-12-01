import type { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { FachFehler } from "../fehler";
import { planePosition, sortiereSchritte, verteileAufBestellungen, type Vorrat } from "../domain/pickplan";
import type { ErpBestellung, ErpHerkunft, ErpPickliste } from "../erp/types";
import { liveBus } from "../station/liveBus";
import { pushAnstossen } from "../signale";
import { buchen, platzText } from "./lager";
import { LED, ledAusPraefix, ledBereich } from "./leds";
import { belegteBreite } from "./platzvergabe";

/** Debounce für den Push nach Pick-Ende. */
export const PUSH_NACH_PICK_MS = 30_000;

const AKTIVE_STATUS = ["in_arbeit"];

/** Pickliste aus dem ERP in den Cache übernehmen. Eine laufende Liste behält ihre Schritte. */
export async function picklisteUebernehmen(p: ErpPickliste, etag: string | null, db: PrismaClient = defaultPrisma, jetzt = new Date()) {
  const lokal = await db.pickliste.findUnique({ where: { id: p.id }, include: { positionen: { include: { schritte: true } } } });
  const laeuft = lokal && lokal.status === "in_arbeit" && lokal.positionen.some((x) => x.schritte.length > 0);

  if (p.status === "storniert" && lokal && lokal.status === "in_arbeit") {
    await picklisteAbbrechen(p.id, db, "storniert");
    return db.pickliste.update({ where: { id: p.id }, data: { version: p.version, etag } });
  }

  if (laeuft) {
    // Nur Version merken; Positionen nicht unter dem laufenden Pick austauschen
    return db.pickliste.update({ where: { id: p.id }, data: { version: p.version, etag, geholtAm: jetzt } });
  }
  // Abgeschlossene, noch nicht gesendete Ergebnisse nicht durch den ERP-Stand überschreiben
  if (lokal && (lokal.status === "fertig" || lokal.status === "fehlmenge") && !lokal.ergebnisGesendet) {
    return db.pickliste.update({ where: { id: p.id }, data: { etag, geholtAm: jetzt } });
  }

  return db.$transaction(async (tx) => {
    const daten = {
      typ: p.typ,
      status: p.status,
      version: p.version,
      etag,
      bestellungen: JSON.stringify(p.bestellungen),
      erstellt: new Date(p.erstellt),
      geaendert: new Date(p.geaendert),
      geholtAm: jetzt,
    };
    await tx.pickliste.upsert({ where: { id: p.id }, create: { id: p.id, ...daten }, update: daten });
    await tx.pickPosition.deleteMany({ where: { picklisteId: p.id } });
    for (const pos of p.positionen) {
      await tx.pickPosition.create({
        data: {
          id: pos.id,
          picklisteId: p.id,
          artikelId: pos.artikel_id,
          sku: pos.sku,
          bezeichnung: pos.bezeichnung,
          mengeSoll: pos.menge_soll,
          herkunft: JSON.stringify(pos.herkunft),
        },
      });
    }
    return tx.pickliste.findUniqueOrThrow({ where: { id: p.id } });
  });
}

/** Verfügbare Mengen eines Artikels: Bestand minus offene Schritte anderer laufender Listen. */
async function vorratFuer(db: PrismaClient, artikelId: number, ausserListe: number): Promise<Vorrat[]> {
  const inh = await db.inhalt.findMany({
    where: { artikelId, menge: { gt: 0 }, behaelter: { status: "eingelagert", bodenId: { not: null } } },
    include: { behaelter: { include: { boden: true } } },
  });
  const geplant = await db.pickSchritt.findMany({
    where: {
      status: { in: ["offen", "aktiv"] },
      behaelterId: { not: null },
      position: { artikelId, picklisteId: { not: ausserListe }, pickliste: { status: { in: AKTIVE_STATUS } } },
    },
  });
  return inh.map((i) => ({
    behaelterId: i.behaelterId,
    menge: i.menge - geplant.filter((g) => g.behaelterId === i.behaelterId).reduce((s, g) => s + g.mengeSoll, 0),
    sektion: i.behaelter.boden!.sektion,
    ebene: i.behaelter.boden!.ebene,
    startMm: i.behaelter.startMm ?? 0,
  }));
}

/** Schritte planen (ersetzt nicht erledigte Schritte). */
export async function picklistePlanen(listeId: number, db: PrismaClient = defaultPrisma) {
  const liste = await db.pickliste.findUnique({ where: { id: listeId }, include: { positionen: { include: { schritte: true } } } });
  if (!liste) throw new FachFehler("lager_nicht_gefunden", `Pickliste ${listeId} unbekannt`, 404);

  const alle = [];
  for (const pos of liste.positionen) {
    const erledigt = pos.schritte.filter((s) => s.status === "erledigt").reduce((s, x) => s + (x.mengeIst ?? 0), 0);
    const offen = pos.mengeSoll - erledigt;
    if (offen <= 0) continue;
    const vorrat = await vorratFuer(db, pos.artikelId, listeId);
    alle.push(...planePosition({ positionId: pos.id, artikelId: pos.artikelId, mengeSoll: offen }, vorrat));
  }
  const sortiert = sortiereSchritte(alle);
  const posIds = liste.positionen.map((p) => p.id);
  const erledigtZahl = await db.pickSchritt.count({ where: { positionId: { in: posIds }, status: "erledigt" } });

  await db.$transaction(async (tx) => {
    await tx.pickSchritt.deleteMany({ where: { positionId: { in: posIds }, status: { not: "erledigt" } } });
    let nr = erledigtZahl;
    for (const s of sortiert) {
      await tx.pickSchritt.create({
        data: {
          positionId: s.positionId,
          behaelterId: s.behaelterId,
          reihenfolge: ++nr,
          mengeSoll: s.mengeSoll,
          status: s.behaelterId ? "offen" : "fehlmenge",
          mengeIst: s.behaelterId ? null : 0,
        },
      });
    }
  });
  return picklisteLaden(listeId, db);
}

/** Starten: planen, Status in_arbeit, ersten Schritt aktivieren, LEDs. Die ERP-Meldung macht der Aufrufer. */
export async function picklisteStarten(listeId: number, db: PrismaClient = defaultPrisma, jetzt = new Date()) {
  const liste = await db.pickliste.findUnique({ where: { id: listeId } });
  if (!liste) throw new FachFehler("lager_nicht_gefunden", `Pickliste ${listeId} unbekannt`, 404);
  if (liste.status === "storniert") throw new FachFehler("lager_version_konflikt", "Pickliste ist storniert", 409);
  if (liste.status === "fertig" || liste.status === "fehlmenge") throw new FachFehler("lager_ungueltig", "Pickliste ist bereits abgeschlossen", 409);
  await db.pickliste.update({ where: { id: listeId }, data: { status: "in_arbeit", gestartetAm: liste.gestartetAm ?? jetzt } });
  await picklistePlanen(listeId, db);
  return naechsterSchritt(listeId, db, jetzt);
}

/** Nächsten offenen Schritt aktivieren, LEDs aktualisieren; wenn keiner mehr offen ist: abschließen. */
export async function naechsterSchritt(listeId: number, db: PrismaClient = defaultPrisma, jetzt = new Date()) {
  const schritte = await schritteVon(listeId, db);
  const aktiv = schritte.find((s) => s.status === "aktiv") ?? schritte.find((s) => s.status === "offen");
  if (!aktiv) {
    await picklisteAbschliessen(listeId, db, jetzt);
  } else {
    if (aktiv.status !== "aktiv") await db.pickSchritt.update({ where: { id: aktiv.id }, data: { status: "aktiv" } });
    await db.pickliste.update({ where: { id: listeId }, data: { aktiverSchrittId: aktiv.id } });
    await pickLeds(listeId, db);
  }
  liveBus().pick(listeId);
  return picklisteLaden(listeId, db);
}

async function schritteVon(listeId: number, db: PrismaClient) {
  return db.pickSchritt.findMany({ where: { position: { picklisteId: listeId } }, orderBy: { reihenfolge: "asc" }, include: { position: true } });
}

/** LEDs: aktueller Schritt blau blinkend, weitere offene Schritte blau gedimmt. */
export async function pickLeds(listeId: number, db: PrismaClient = defaultPrisma) {
  ledAusPraefix(LED.pickPraefix(listeId));
  const schritte = await schritteVon(listeId, db);
  const behIds = [...new Set(schritte.filter((s) => s.behaelterId && (s.status === "offen" || s.status === "aktiv")).map((s) => s.behaelterId!))];
  const beh = await db.behaelter.findMany({ where: { id: { in: behIds } }, include: { typ: true, boden: true } });
  const aktiv = schritte.find((s) => s.status === "aktiv");
  for (const s of schritte) {
    if (s.status !== "offen" || !s.behaelterId || s.behaelterId === aktiv?.behaelterId) continue;
    const b = beh.find((x) => x.id === s.behaelterId);
    if (b?.boden && b.startMm != null) {
      ledBereich(LED.pickWeitere(listeId, s.id), b.boden, b.startMm, belegteBreite(b), { farbe: "blau", modus: "an", hell: 40, prio: 1 });
    }
  }
  if (aktiv?.behaelterId) {
    const b = beh.find((x) => x.id === aktiv.behaelterId);
    if (b?.boden && b.startMm != null) {
      ledBereich(LED.pickAktiv(listeId), b.boden, b.startMm, belegteBreite(b), { farbe: "blau", modus: "blink", prio: 2 });
    }
  }
}

/**
 * Schritt bestätigen: Menge aus dem Behälter nehmen, Kommission-Buchungen je Bestellung, nächster Schritt.
 * mengeIst < mengeSoll ist erlaubt (Fehlmenge im Behälter); mengeIst > Bestand nicht.
 */
export async function schrittBestaetigen(schrittId: number, mengeIst: number, quelle: "station" | "ui", db: PrismaClient = defaultPrisma, jetzt = new Date()) {
  if (!Number.isInteger(mengeIst) || mengeIst < 0) throw new FachFehler("lager_ungueltig", "Menge muss eine ganze Zahl >= 0 sein");
  const s = await db.pickSchritt.findUnique({ where: { id: schrittId }, include: { position: { include: { pickliste: true } } } });
  if (!s) throw new FachFehler("lager_nicht_gefunden", "Schritt unbekannt", 404);
  if (s.status === "erledigt") throw new FachFehler("lager_ungueltig", "Schritt ist bereits erledigt", 409);
  if (s.position.pickliste.status !== "in_arbeit") throw new FachFehler("lager_ungueltig", "Pickliste läuft nicht", 409);
  const liste = s.position.pickliste;

  await db.$transaction(async (tx) => {
    if (s.behaelterId && mengeIst > 0) {
      const inh = await tx.inhalt.findUnique({ where: { behaelterId_artikelId: { behaelterId: s.behaelterId, artikelId: s.position.artikelId } } });
      if (!inh || inh.menge < mengeIst) throw new FachFehler("lager_ungueltig", `Im Behälter sind nur ${inh?.menge ?? 0} Stück`, 409);
      await tx.inhalt.update({ where: { id: inh.id }, data: { menge: inh.menge - mengeIst } });

      const herkunft = JSON.parse(s.position.herkunft) as ErpHerkunft[];
      const bisher = await tx.buchung.findMany({ where: { picklisteId: liste.id, artikelId: s.position.artikelId, art: "kommission" } });
      const bereits = new Map<number, number>();
      for (const b of bisher) if (b.orderId != null) bereits.set(b.orderId, (bereits.get(b.orderId) ?? 0) - b.mengeDelta);
      const verteilung = verteileAufBestellungen(mengeIst, herkunft, bereits);
      for (const v of verteilung) {
        await buchen(tx, {
          artikelId: s.position.artikelId,
          mengeDelta: -v.menge,
          art: "kommission",
          behaelterId: s.behaelterId,
          picklisteId: liste.id,
          orderId: v.orderId,
          quelle,
        }, jetzt);
      }
    }
    await tx.pickSchritt.update({ where: { id: schrittId }, data: { status: "erledigt", mengeIst, quelle } });
  });

  if (s.behaelterId && mengeIst > 0) liveBus().behaelter(s.behaelterId);
  return naechsterSchritt(liste.id, db, jetzt);
}

/** Schritt überspringen = 0 entnommen. Die fehlende Menge wird beim Abschluss Fehlmenge. */
export async function schrittUeberspringen(schrittId: number, db: PrismaClient = defaultPrisma) {
  return schrittBestaetigen(schrittId, 0, "ui", db);
}

/** Abschluss: Status fertig/fehlmenge, LEDs aus, Push in 30 s. */
export async function picklisteAbschliessen(listeId: number, db: PrismaClient = defaultPrisma, jetzt = new Date()) {
  const liste = await db.pickliste.findUnique({ where: { id: listeId }, include: { positionen: { include: { schritte: true } } } });
  if (!liste) throw new FachFehler("lager_nicht_gefunden", `Pickliste ${listeId} unbekannt`, 404);
  const fehlt = liste.positionen.some((p) => p.schritte.reduce((s, x) => s + (x.mengeIst ?? 0), 0) < p.mengeSoll);
  await db.pickSchritt.updateMany({
    where: { positionId: { in: liste.positionen.map((p) => p.id) }, status: { in: ["offen", "aktiv"] } },
    data: { status: "fehlmenge", mengeIst: 0 },
  });
  await db.pickliste.update({
    where: { id: listeId },
    data: { status: fehlt ? "fehlmenge" : "fertig", abgeschlossenAm: jetzt, aktiverSchrittId: null },
  });
  ledAusPraefix(LED.pickPraefix(listeId));
  liveBus().pick(listeId);
  pushAnstossen(PUSH_NACH_PICK_MS);
}

/** Abbruch: offene Schritte verwerfen, Liste zurück auf offen (bzw. storniert), LEDs aus. Gebuchtes bleibt gebucht. */
export async function picklisteAbbrechen(listeId: number, db: PrismaClient = defaultPrisma, neuerStatus: "offen" | "storniert" = "offen") {
  const liste = await db.pickliste.findUnique({ where: { id: listeId }, include: { positionen: true } });
  if (!liste) throw new FachFehler("lager_nicht_gefunden", `Pickliste ${listeId} unbekannt`, 404);
  await db.pickSchritt.deleteMany({ where: { positionId: { in: liste.positionen.map((p) => p.id) }, status: { not: "erledigt" } } });
  await db.pickliste.update({ where: { id: listeId }, data: { status: neuerStatus, aktiverSchrittId: null } });
  ledAusPraefix(LED.pickPraefix(listeId));
  liveBus().pick(listeId);
}

/** Aktiver bzw. offener Pick-Schritt für einen Behälter (für die Station). */
export async function pickFuerBehaelter(behaelterId: string, db: PrismaClient = defaultPrisma) {
  const s = await db.pickSchritt.findMany({
    where: { behaelterId, status: { in: ["aktiv", "offen"] }, position: { pickliste: { status: "in_arbeit" } } },
    include: { position: { include: { pickliste: true } } },
    orderBy: { reihenfolge: "asc" },
  });
  return s.find((x) => x.status === "aktiv") ?? s[0] ?? null;
}

/** Pickliste mit Schritten, Fortschritt und Packliste für UI und Tablet. */
export async function picklisteLaden(listeId: number, db: PrismaClient = defaultPrisma) {
  const liste = await db.pickliste.findUnique({
    where: { id: listeId },
    include: { positionen: { include: { schritte: { orderBy: { reihenfolge: "asc" } } }, orderBy: { id: "asc" } } },
  });
  if (!liste) return null;
  const behIds = liste.positionen.flatMap((p) => p.schritte.map((s) => s.behaelterId)).filter((x): x is string => !!x);
  const beh = await db.behaelter.findMany({ where: { id: { in: behIds } } });
  const bestellungen = JSON.parse(liste.bestellungen) as ErpBestellung[];

  const schritte = liste.positionen
    .flatMap((p) =>
      p.schritte.map((s) => {
        const b = beh.find((x) => x.id === s.behaelterId);
        return {
          id: s.id,
          reihenfolge: s.reihenfolge,
          status: s.status,
          behaelterId: s.behaelterId,
          platz: b?.bodenId && b.startMm != null ? platzText(b.bodenId, b.startMm) : null,
          bodenId: b?.bodenId ?? null,
          sku: p.sku,
          bezeichnung: p.bezeichnung,
          artikelId: p.artikelId,
          mengeSoll: s.mengeSoll,
          mengeIst: s.mengeIst,
          quelle: s.quelle,
        };
      }),
    )
    .sort((a, b) => a.reihenfolge - b.reihenfolge);

  const positionen = liste.positionen.map((p) => ({
    id: p.id,
    artikelId: p.artikelId,
    sku: p.sku,
    bezeichnung: p.bezeichnung,
    mengeSoll: p.mengeSoll,
    mengeIst: p.schritte.reduce((s, x) => s + (x.mengeIst ?? 0), 0),
    herkunft: JSON.parse(p.herkunft) as ErpHerkunft[],
  }));

  const gesamtSoll = positionen.reduce((s, p) => s + p.mengeSoll, 0);
  const gesamtIst = positionen.reduce((s, p) => s + p.mengeIst, 0);

  return {
    id: liste.id,
    typ: liste.typ,
    status: liste.status,
    version: liste.version,
    bestellungen,
    statusAusstehend: liste.statusAusstehend,
    abgeschlossenAm: liste.abgeschlossenAm?.toISOString() ?? null,
    ergebnisGesendet: liste.ergebnisGesendet?.toISOString() ?? null,
    aktiverSchrittId: liste.aktiverSchrittId,
    positionen,
    schritte,
    fortschritt: { soll: gesamtSoll, ist: gesamtIst, schritteErledigt: schritte.filter((s) => s.status === "erledigt" || s.status === "fehlmenge").length, schritteGesamt: schritte.length },
    packliste: await packliste(liste.id, positionen, bestellungen, db),
  };
}

export type PicklisteVoll = NonNullable<Awaited<ReturnType<typeof picklisteLaden>>>;

/** Packliste je Bestellung: Soll aus herkunft, Ist aus den Kommission-Buchungen. */
async function packliste(
  listeId: number,
  positionen: { artikelId: number; sku: string; bezeichnung: string; herkunft: ErpHerkunft[] }[],
  bestellungen: ErpBestellung[],
  db: PrismaClient,
) {
  const buch = await db.buchung.findMany({ where: { picklisteId: listeId, art: "kommission" } });
  const out = new Map<number, { orderId: number; nummer: string; kunde: string; zeilen: { sku: string; bezeichnung: string; aus: string; soll: number; ist: number }[] }>();
  for (const b of bestellungen) out.set(b.order_id, { orderId: b.order_id, nummer: b.nummer, kunde: b.kunde, zeilen: [] });
  for (const p of positionen) {
    const sollJe = new Map<number, { soll: number; aus: string[] }>();
    for (const h of p.herkunft) {
      const e = sollJe.get(h.order_id) ?? { soll: 0, aus: [] };
      e.soll += h.menge;
      e.aus.push(h.aus);
      sollJe.set(h.order_id, e);
    }
    for (const [orderId, e] of sollJe) {
      const ist = 0 - buch.filter((b) => b.orderId === orderId && b.artikelId === p.artikelId).reduce((s, b) => s + b.mengeDelta, 0) || 0;
      if (!out.has(orderId)) out.set(orderId, { orderId, nummer: String(orderId), kunde: "", zeilen: [] });
      out.get(orderId)!.zeilen.push({ sku: p.sku, bezeichnung: p.bezeichnung, aus: [...new Set(e.aus)].join(", "), soll: e.soll, ist });
    }
  }
  return [...out.values()];
}
