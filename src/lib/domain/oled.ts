/** OLED der Station: 4 Zeilen à 16 Zeichen, nur ASCII (die Schrift kennt keine Umlaute). */
export const OLED_ZEILEN = 4;
export const OLED_BREITE = 16;

const ERSATZ: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss", "·": "-", "×": "x", "–": "-", "—": "-", "→": ">", "…": "..." };

export function ascii(text: string): string {
  return text
    .replace(/[äöüÄÖÜß·×–—→…]/g, (c) => ERSATZ[c] ?? c)
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "");
}

/** Formatiert bis zu 4 Zeilen, kürzt jede auf 16 Zeichen und füllt fehlende mit "". */
export function oled(...zeilen: (string | null | undefined)[]): string[] {
  const out = zeilen
    .filter((z): z is string => z != null)
    .slice(0, OLED_ZEILEN)
    .map((z) => ascii(z).slice(0, OLED_BREITE));
  while (out.length < OLED_ZEILEN) out.push("");
  return out;
}

/** Kurze Behälter-ID fürs Display: "L16-B-000123" → "B-000123". */
export function kurzId(id: string): string {
  return id.startsWith("L16-") ? id.slice(4) : id;
}
