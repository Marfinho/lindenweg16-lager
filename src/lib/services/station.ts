/**
 * Logik hinter der Stations-API. Nur lokale DB und Speicher, nie das Internet.
 * Jede Antwort enthält `anzeige`: 4 Zeilen à 16 Zeichen für das OLED.
 */
import type { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { FachFehler } from "../fehler";
import { mengeAusGewicht } from "../domain/menge";
import { kurzId, oled } from "../domain/oled";
import { liveBus } from "../station/liveBus";
import { artikelZuordnen, behaelterJson, behaelterLaden, mengeSetzen } from "./lager";
import { LED, ledAus, ledBereich, ledBoden } from "./leds";
import { pickFuerBehaelter, schrittBestaetigen } from "./picken";
import { platzBestaetigen, platzFreigeben, platzSuchen } from "./platzvergabe";

export const BEHAELTER_ID = /^L16-B-\d{6}$/;

function idPruefen(id: string) {
  if (!BEHAELTER_ID.test(id)) throw new FachFehler("lager_ungueltig", `Ungültige Behälter-ID ${id}`, 400, { anzeige: oled("Ungueltiger QR", id) });
}

/** GET /api/station/behaelter/{id} */
export async function stationBehaelter(id: string, db: PrismaClient = defaultPrisma) {
  idPruefen(id);
  const b = await behaelterLaden(id, db);
  if (!b) {
    return { bekannt: false, id, anzeige: oled(kurzId(id), "Neuer Behaelter", "Leer auflegen", "OK = Tara") };
  }
  const json = behaelterJson(b);
  const schritt = await pickFuerBehaelter(id, db);
  let pick = null;
  if (schritt) {
    const inh = json.inhalt.find((i) => i.artikelId === schritt.position.artikelId);
    pick = {
      schrittId: schritt.id,
      picklisteId: schritt.position.picklisteId,
      artikelId: schritt.position.artikelId,
      sku: schritt.position.sku,
      mengeSoll: schritt.mengeSoll,
      mengeVorher: inh?.menge ?? 0,
      stueckgewichtG: inh?.stueckgewichtG ?? null,
    };
  }
  const wiegbar = json.inhalt.length === 1 && json.inhalt[0].stueckgewichtG != null && json.taraG != null;
  const eins = json.inhalt.length === 1 ? json.inhalt[0] : null;

  let anzeige: string[];
  if (pick) anzeige = oled(pick.sku, `${pick.mengeSoll} entnehmen`, `Bestand ${pick.mengeVorher}`, wiegbar ? "OK = buchen" : "Am Handy buchen");
  else if (json.taraG == null) anzeige = oled(kurzId(id), "Tara fehlt", "Leer auflegen", "OK = Tara");
  else if (json.inhalt.length === 0) anzeige = oled(kurzId(id), "Kein Artikel", "Am Tablet/Handy", "zuordnen");
  else if (json.inhalt.length > 1) anzeige = oled(kurzId(id), `${json.inhalt.length} Artikel`, "Manuell zaehlen", json.platz?.text ?? "");
  else if (eins!.stueckgewichtG == null) anzeige = oled(eins!.sku, "Stueckgewicht?", "Referenz zaehlen", "");
  else anzeige = oled(eins!.sku, `${eins!.menge} Stk`, json.platz?.text ?? "nicht eingelagert", "OK = zaehlen");

  return { bekannt: true, ...json, wiegbar, pick, anzeige };
}

/** POST tara: unbekannte ID legt den Behälter an. */
export async function stationTara(id: string, taraG: number, db: PrismaClient = defaultPrisma) {
  idPruefen(id);
  if (!(taraG >= 0)) throw new FachFehler("lager_ungueltig", "taraG fehlt");
  const b = await db.behaelter.upsert({ where: { id }, create: { id, taraG }, update: { taraG } });
  liveBus().behaelter(id);
  return { id: b.id, taraG: b.taraG, anzeige: oled(kurzId(id), `Tara ${taraG.toFixed(0)} g`, "gespeichert", "") };
}

/** POST referenz: Stückgewicht aus Referenzzählung. */
export async function stationReferenz(
  id: string,
  p: { artikelId?: number; stueckgewichtG: number; referenzN: number },
  db: PrismaClient = defaultPrisma,
) {
  idPruefen(id);
  if (!(p.stueckgewichtG > 0) || !(p.referenzN > 0)) throw new FachFehler("lager_ungueltig", "stueckgewichtG und referenzN müssen > 0 sein");
  const b = await db.behaelter.findUnique({ where: { id }, include: { inhalt: true } });
  if (!b) throw new FachFehler("lager_nicht_gefunden", "Behälter unbekannt", 404, { anzeige: oled(kurzId(id), "Unbekannt", "Erst Tara", "") });
  let artikelId = p.artikelId;
  if (artikelId == null) {
    if (b.inhalt.length !== 1) {
      throw new FachFehler("artikel_waehlen", "Artikel zuordnen", 409, { anzeige: oled(kurzId(id), "Artikel?", "Am Tablet/Handy", "zuordnen") });
    }
    artikelId = b.inhalt[0].artikelId;
  } else {
    await artikelZuordnen(id, artikelId, db);
  }
  const inh = await db.inhalt.update({
    where: { behaelterId_artikelId: { behaelterId: id, artikelId } },
    data: { stueckgewichtG: p.stueckgewichtG, referenzN: p.referenzN },
    include: { artikel: true },
  });
  liveBus().behaelter(id);
  return {
    artikelId,
    stueckgewichtG: inh.stueckgewichtG,
    referenzN: inh.referenzN,
    anzeige: oled(inh.artikel.sku, `${p.stueckgewichtG.toFixed(2)} g/Stk`, `aus ${p.referenzN} Stk`, "gespeichert"),
  };
}

/**
 * POST wiegung: Menge rechnen.
 * bestand/inventur: Menge setzen und Differenz buchen. pick: entnommene Menge als Kommission buchen.
 * Gewogen wird nur bei genau einem Artikel im Behälter; Mischbehälter werden manuell gezählt.
 */
export async function stationWiegung(id: string, p: { bruttoG: number; aktion: "bestand" | "inventur" | "pick" }, db: PrismaClient = defaultPrisma) {
  idPruefen(id);
  const b = await db.behaelter.findUnique({ where: { id }, include: { inhalt: { include: { artikel: true } } } });
  if (!b) throw new FachFehler("lager_nicht_gefunden", "Behälter unbekannt", 404, { anzeige: oled(kurzId(id), "Unbekannt", "Erst Tara", "") });
  if (b.taraG == null) throw new FachFehler("tara_fehlt", "Tara fehlt", 409, { anzeige: oled(kurzId(id), "Tara fehlt", "Leer auflegen", "OK = Tara") });
  if (b.inhalt.length === 0) throw new FachFehler("artikel_waehlen", "Kein Artikel zugeordnet", 409, { anzeige: oled(kurzId(id), "Kein Artikel", "Am Tablet/Handy", "zuordnen") });
  if (b.inhalt.length > 1) {
    throw new FachFehler("manuell_zaehlen", "Mischbehälter: bitte manuell zählen", 409, { anzeige: oled(kurzId(id), `${b.inhalt.length} Artikel`, "Manuell zaehlen", "am Tablet/Handy") });
  }
  const inh = b.inhalt[0];
  if (inh.stueckgewichtG == null) {
    throw new FachFehler("referenz_fehlt", "Stückgewicht fehlt", 409, { anzeige: oled(inh.artikel.sku, "Stueckgewicht?", "Referenz zaehlen", "") });
  }

  const m = mengeAusGewicht(p.bruttoG, b.taraG, inh.stueckgewichtG);
  if (!m.ok) {
    return { nachzaehlen: true, roh: Number(m.roh.toFixed(2)), grund: m.grund, anzeige: oled(inh.artikel.sku, "Nachzaehlen!", m.grund.slice(0, 16), `ca. ${m.roh.toFixed(1)} Stk`) };
  }

  if (p.aktion === "pick") {
    const schritt = await pickFuerBehaelter(id, db);
    if (!schritt || schritt.position.artikelId !== inh.artikelId) {
      throw new FachFehler("kein_pick", "Kein Pick für diesen Behälter aktiv", 409, { anzeige: oled(kurzId(id), "Kein Pick aktiv", "", "") });
    }
    const entnommen = inh.menge - m.menge;
    if (entnommen < 0) {
      return { nachzaehlen: true, roh: m.roh, grund: "Mehr als vorher", anzeige: oled(inh.artikel.sku, "Nachzaehlen!", "Mehr als vorher", `${m.menge} > ${inh.menge}`) };
    }
    const liste = await schrittBestaetigen(schritt.id, entnommen, "station", db);
    const erfuellt = entnommen >= schritt.mengeSoll;
    return {
      nachzaehlen: false,
      menge: m.menge,
      entnommen,
      mengeSoll: schritt.mengeSoll,
      fortschritt: liste?.fortschritt,
      anzeige: oled(inh.artikel.sku, `${entnommen}/${schritt.mengeSoll} gebucht`, erfuellt ? "Zurueckstellen" : "FEHLMENGE", `Rest ${m.menge} Stk`),
    };
  }

  const r = await mengeSetzen({ behaelterId: id, artikelId: inh.artikelId, menge: m.menge, art: p.aktion, quelle: "station" }, db);
  liveBus().behaelter(id);
  const vz = r.delta > 0 ? `+${r.delta}` : `${r.delta}`;
  return {
    nachzaehlen: false,
    menge: m.menge,
    delta: r.delta,
    buchung: r.buchung?.uuid ?? null,
    anzeige: oled(inh.artikel.sku, `${m.menge} Stk`, r.delta === 0 ? "unveraendert" : `${vz} gebucht`, p.aktion === "inventur" ? "Inventur" : ""),
  };
}

/** POST platz/suche: Best Fit, reservieren, LED grün blinkend bzw. gelb fürs Zusammenschieben. */
export async function stationPlatzSuche(behaelterId: string, db: PrismaClient = defaultPrisma) {
  idPruefen(behaelterId);
  const r = await platzSuchen(behaelterId, db);
  if (r.art === "platz") {
    ledBereich(LED.platz(behaelterId), r.boden, r.startMm, r.breiteMm, { farbe: "gruen", modus: "blink", dauerS: 120, prio: 3 });
    const text = `${r.boden.id} · ${r.startMm} mm`;
    liveBus().behaelter(behaelterId);
    return {
      art: r.art,
      boden: r.boden.id,
      startMm: r.startMm,
      gedreht: r.gedreht,
      reserviertBis: r.reserviertBis.toISOString(),
      text: `Karton auf ${text} stellen${r.gedreht ? " (gedreht)" : ""}`,
      anzeige: oled("Karton auf", text, r.gedreht ? "GEDREHT" : "", "OK = steht"),
    };
  }
  if (r.art === "zusammenschieben") {
    ledBoden(LED.zusammen(behaelterId), r.boden, { farbe: "gelb", modus: "puls", dauerS: 300, prio: 1 });
    return {
      art: r.art,
      boden: r.boden.id,
      freiMm: r.freiMm,
      text: `Kein Platz frei. Boden ${r.boden.id} zusammenschieben (frei ${r.freiMm} mm), dann erneut suchen.`,
      anzeige: oled("Kein Platz", `${r.boden.id} zusammen-`, "schieben, dann", "neu suchen"),
    };
  }
  return { art: r.art, text: r.grund, anzeige: oled("Kein Platz", r.grund.slice(0, 16), r.grund.slice(16, 32), "") };
}

export async function stationPlatzBestaetigen(behaelterId: string, db: PrismaClient = defaultPrisma) {
  idPruefen(behaelterId);
  const b = await platzBestaetigen(behaelterId, db);
  ledAus(LED.platz(behaelterId));
  ledAus(LED.zusammen(behaelterId));
  liveBus().behaelter(behaelterId);
  return { boden: b.bodenId, startMm: b.startMm, anzeige: oled(kurzId(behaelterId), "eingelagert", `${b.bodenId} ${b.startMm} mm`, "") };
}

export async function stationPlatzFreigeben(behaelterId: string, db: PrismaClient = defaultPrisma) {
  idPruefen(behaelterId);
  await platzFreigeben(behaelterId, db);
  ledAus(LED.platz(behaelterId));
  ledAus(LED.zusammen(behaelterId));
  liveBus().behaelter(behaelterId);
  return { anzeige: oled(kurzId(behaelterId), "abgebrochen", "", "") };
}
