import { MM_PRO_LED } from "./konstanten";

export interface BodenLed {
  ledKette: string;
  ledStart: number;
  ledAnzahl: number;
  offsetMm: number;
  richtung: number; // +1 | -1
}

export interface LedBereich {
  kette: string;
  von: number; // kleinster Index, Bereich ist immer [von, von + anzahl)
  anzahl: number;
}

/** Indexbereich, den der Boden auf seiner Kette belegt. */
export function bodenBereich(b: BodenLed): LedBereich {
  const von = b.richtung >= 0 ? b.ledStart : b.ledStart - b.ledAnzahl + 1;
  return { kette: b.ledKette, von, anzahl: b.ledAnzahl };
}

/**
 * LED-Bereich für einen Behälter.
 * idx = ledStart + richtung * round((startMm - offsetMm) / 16,667), anzahl = ceil(breite / 16,667).
 * Bei richtung -1 läuft die Kette rückwärts: der Behälter belegt idx, idx-1, …, idx-anzahl+1.
 * Ergebnis wird auf den Bereich des Bodens begrenzt.
 */
export function ledFuerBehaelter(b: BodenLed, startMm: number, breiteMm: number): LedBereich {
  const richtung = b.richtung >= 0 ? 1 : -1;
  const idx = b.ledStart + richtung * Math.round((startMm - b.offsetMm) / MM_PRO_LED);
  const anzahl = Math.max(1, Math.ceil(breiteMm / MM_PRO_LED - 1e-9));
  let von = richtung === 1 ? idx : idx - anzahl + 1;
  let bis = von + anzahl - 1;

  const grenze = bodenBereich(b);
  const gVon = grenze.von;
  const gBis = grenze.von + grenze.anzahl - 1;
  von = Math.max(von, gVon);
  bis = Math.min(bis, gBis);
  if (bis < von) {
    // komplett außerhalb (Kalibrierung falsch): eine LED am nächsten Rand
    const r = von > gBis ? gBis : gVon;
    return { kette: b.ledKette, von: r, anzahl: 1 };
  }
  return { kette: b.ledKette, von, anzahl: bis - von + 1 };
}

/** LED-Bereich für einen ganzen Boden (z. B. "zusammenschieben"). */
export function ledFuerBoden(b: BodenLed): LedBereich {
  return bodenBereich(b);
}

/**
 * Kalibrierung: Die LED mit Index `index` leuchtet, gemessen wurde ihre Position `gemessenMm`
 * ab der linken Bodenkante. Daraus folgt der Offset.
 */
export function offsetAusMessung(b: Pick<BodenLed, "ledStart" | "richtung">, index: number, gemessenMm: number): number {
  const richtung = b.richtung >= 0 ? 1 : -1;
  const schritte = (index - b.ledStart) * richtung;
  return Math.round(gemessenMm - schritte * MM_PRO_LED);
}
