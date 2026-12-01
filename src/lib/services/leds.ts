import type { Boden, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { ledFuerBehaelter, ledFuerBoden } from "../domain/led";
import { ledBus } from "../mqtt/client";
import type { Farbe, Modus } from "../mqtt/ledState";
import { belegteBreite } from "./platzvergabe";

export interface LedAuftrag {
  farbe: Farbe;
  modus: Modus;
  dauerS?: number;
  hell?: number;
  prio?: number;
}

/** LEDs über einem Bereich eines Bodens. */
export function ledBereich(schluessel: string, boden: Boden, startMm: number, breiteMm: number, a: LedAuftrag) {
  const bus = ledBus();
  const b = ledFuerBehaelter(boden, startMm, breiteMm);
  bus.senden(bus.zustand.setze(schluessel, { ...b, ...a }));
  return b;
}

/** LEDs über einem ganzen Boden. */
export function ledBoden(schluessel: string, boden: Boden, a: LedAuftrag) {
  const bus = ledBus();
  const b = ledFuerBoden(boden);
  bus.senden(bus.zustand.setze(schluessel, { ...b, ...a }));
  return b;
}

/** LEDs über einem eingelagerten Behälter. Liefert false, wenn der Behälter keinen Platz hat. */
export async function ledBehaelter(schluessel: string, behaelterId: string, a: LedAuftrag, db: PrismaClient = defaultPrisma) {
  const b = await db.behaelter.findUnique({ where: { id: behaelterId }, include: { typ: true, boden: true } });
  if (!b?.boden || b.startMm == null) return false;
  ledBereich(schluessel, b.boden, b.startMm, belegteBreite(b), a);
  return true;
}

export function ledAus(schluessel: string) {
  const bus = ledBus();
  bus.senden(bus.zustand.loesche(schluessel));
}

export function ledAusPraefix(praefix: string) {
  const bus = ledBus();
  bus.senden(bus.zustand.loeschePraefix(praefix));
}

/** Schlüssel der Segmente, damit sich die Anzeigen nicht gegenseitig löschen. */
export const LED = {
  platz: (id: string) => `platz:${id}`,
  zusammen: (id: string) => `zusammen:${id}`,
  zeigen: (id: string) => `zeigen:${id}`,
  pickAktiv: (listeId: number) => `pick:${listeId}:aktiv`,
  pickWeitere: (listeId: number, schrittId: number) => `pick:${listeId}:s${schrittId}`,
  pickPraefix: (listeId: number) => `pick:${listeId}:`,
};
