import { MM_PRO_LED } from "./konstanten";
import { bodenBereich, type BodenLed } from "./led";

/** Ein IVAR-Feld zwischen zwei Seitenteilen. Alle Maße in mm. */
export interface SektionMasse {
  breiteMm: number;
  tiefeMm: number;
  hoeheMm: number;
  bodenStaerkeMm: number;
  obenFreiMm: number;
}

/** Häufige IVAR-Maße als Vorschläge (Seitenteil-Höhe, Tiefe). Nutzbare Breite bitte messen. */
export const IVAR_HOEHEN = [1240, 1790, 2260];
export const IVAR_TIEFEN = [300, 500];
export const STANDARD_SEKTION: SektionMasse = { breiteMm: 790, tiefeMm: 300, hoeheMm: 2260, bodenStaerkeMm: 20, obenFreiMm: 400 };

/** Mindestens so viel Luft muss zwischen zwei Böden bleiben, sonst ist es ein Tippfehler. */
export const MIN_LICHTE_HOEHE = 50;

/**
 * Lichte Höhe je Boden: Abstand bis zur Unterkante des nächsten Bodens.
 * Über dem obersten Boden gilt `obenFreiMm`. `positionen` = Oberkanten, aufsteigend sortiert.
 */
export function lichteHoehen(s: Pick<SektionMasse, "bodenStaerkeMm" | "obenFreiMm">, positionen: number[]): number[] {
  return positionen.map((p, i) => (i < positionen.length - 1 ? positionen[i + 1] - s.bodenStaerkeMm - p : s.obenFreiMm));
}

/** Fehler im Aufbau einer Sektion (leer = in Ordnung). `positionen` in beliebiger Reihenfolge. */
export function pruefeSektion(id: string, s: SektionMasse, positionen: number[]): string[] {
  const f: string[] = [];
  if (s.breiteMm < 100) f.push(`${id}: Breite zu klein`);
  if (s.tiefeMm < 100) f.push(`${id}: Tiefe zu klein`);
  if (s.bodenStaerkeMm < 0 || s.bodenStaerkeMm > 100) f.push(`${id}: Bodenstärke 0–100 mm`);
  if (s.obenFreiMm < MIN_LICHTE_HOEHE) f.push(`${id}: Platz über dem obersten Boden zu klein`);
  if (positionen.length > 99) f.push(`${id}: höchstens 99 Böden`);
  const p = [...positionen].sort((a, b) => a - b);
  for (const x of p) {
    if (x < 0) f.push(`${id}: Boden unter dem Fußboden (${x} mm)`);
    if (x > s.hoeheMm) f.push(`${id}: Boden bei ${x} mm liegt über dem Seitenteil (${s.hoeheMm} mm)`);
  }
  lichteHoehen(s, p).forEach((h, i) => {
    if (i < p.length - 1 && h < MIN_LICHTE_HOEHE) f.push(`${id}: Böden bei ${p[i]} und ${p[i + 1]} mm liegen zu dicht (lichte Höhe ${h} mm)`);
  });
  return f;
}

/** Gleichmäßig verteilte Böden: unterster bei `untenMm`, oberster bündig mit dem Seitenteil. */
export function gleichmaessig(s: Pick<SektionMasse, "hoeheMm" | "bodenStaerkeMm">, anzahl: number, untenMm = 100): number[] {
  if (anzahl <= 0) return [];
  if (anzahl === 1) return [untenMm];
  const oben = s.hoeheMm - s.bodenStaerkeMm;
  const schritt = (oben - untenMm) / (anzahl - 1);
  return Array.from({ length: anzahl }, (_, i) => Math.round(untenMm + i * schritt));
}

/** Fallback, solange ein Boden nicht vermessen ist: Böden von unten aufeinander stapeln. */
export function gestapelt(boeden: { hoeheMm: number }[], bodenStaerkeMm: number, untenMm = 100): number[] {
  const out: number[] = [];
  let y = untenMm;
  for (const b of boeden) {
    out.push(y);
    y += b.hoeheMm + bodenStaerkeMm;
  }
  return out;
}

/** Position jeder LED eines Bodens in mm ab der linken Bodenkante (Mitte der LED). */
export function ledPositionen(b: BodenLed): { index: number; mm: number }[] {
  const r = b.richtung >= 0 ? 1 : -1;
  const bereich = bodenBereich(b);
  const out: { index: number; mm: number }[] = [];
  for (let index = bereich.von; index < bereich.von + bereich.anzahl; index++) {
    out.push({ index, mm: Math.round((b.offsetMm + (index - b.ledStart) * r * MM_PRO_LED) * 10) / 10 });
  }
  return out.sort((a, c) => a.mm - c.mm);
}

export interface LedSegmentAnzeige {
  schluessel: string;
  kette: string;
  von: number;
  anzahl: number;
  farbe: string;
  modus: string;
  hell?: number;
  bisMs?: number;
}

/**
 * Was eine einzelne LED gerade zeigt: das zuletzt gesendete Segment, das sie abdeckt.
 * `segmente` in Sende-Reihenfolge (wie LedZustand.liste()). Abgelaufene Segmente zählen nicht.
 */
export function ledAnzeige(segmente: LedSegmentAnzeige[], kette: string, index: number, jetzt = Date.now()): LedSegmentAnzeige | null {
  for (let i = segmente.length - 1; i >= 0; i--) {
    const s = segmente[i];
    if (s.kette !== kette || index < s.von || index >= s.von + s.anzahl) continue;
    if (s.bisMs != null && s.bisMs <= jetzt) continue;
    return s;
  }
  return null;
}

/** Lesbarer Name für einen Segment-Schlüssel (Schlüssel siehe services/leds.ts). */
export function segmentZweck(schluessel: string): string {
  const [art, a = "", b = ""] = schluessel.split(":");
  switch (art) {
    case "platz":
      return `Platz für ${a}`;
    case "zusammen":
      return `Zusammenschieben für ${a}`;
    case "zeigen":
      return `Zeigen ${a}`;
    case "pick":
      return b === "aktiv" ? `Pickliste ${a}: aktueller Schritt` : `Pickliste ${a}: weiterer Schritt`;
    case "kalib":
      return `Kalibrierung ${a}`;
    default:
      return schluessel;
  }
}
