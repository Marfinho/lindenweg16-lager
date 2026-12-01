import { NACHZAEHLEN_BIS, NACHZAEHLEN_VON } from "./konstanten";

export type MengeErgebnis =
  | { ok: true; menge: number; roh: number }
  | { ok: false; nachzaehlen: true; roh: number; grund: string };

/**
 * Stückzahl aus Bruttogewicht.
 * roh = (brutto - tara) / stückgewicht. Liegt der Bruchteil in [0,3; 0,7] oder ist roh deutlich negativ,
 * ist das Ergebnis unsicher: nachzählen statt buchen.
 */
export function mengeAusGewicht(bruttoG: number, taraG: number, stueckgewichtG: number): MengeErgebnis {
  if (!(stueckgewichtG > 0)) throw new Error("Stückgewicht fehlt oder ist 0");
  const roh = (bruttoG - taraG) / stueckgewichtG;
  if (roh < -NACHZAEHLEN_VON) {
    return { ok: false, nachzaehlen: true, roh, grund: "Gewicht unter Tara" };
  }
  const rest = roh - Math.floor(roh);
  if (rest >= NACHZAEHLEN_VON && rest <= NACHZAEHLEN_BIS) {
    return { ok: false, nachzaehlen: true, roh, grund: "Gewicht nicht eindeutig" };
  }
  return { ok: true, menge: Math.max(0, Math.round(roh)), roh };
}

/** Stückgewicht aus Referenzwägung. */
export function stueckgewichtAusReferenz(nettoG: number, referenzN: number): number {
  if (referenzN <= 0) throw new Error("Referenzanzahl muss > 0 sein");
  return nettoG / referenzN;
}
