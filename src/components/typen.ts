/** Typen der UI-API (Client-Seite). */
export interface BehaelterDaten {
  id: string;
  status: string;
  typ: { id: number; name: string } | null;
  masse: { breiteMm: number; hoeheMm: number; tiefeMm: number; drehbar: boolean } | null;
  gedreht: boolean;
  taraG: number | null;
  platz: { boden: string; startMm: number; text: string } | null;
  reservierung: { boden: string; startMm: number; bis: string; text: string } | null;
  inhalt: { artikelId: number; sku: string; name: string; menge: number; stueckgewichtG: number | null; referenzN: number | null }[];
  letzteZaehlung: { zeit: string; vorher: number; nachher: number } | null;
}

export interface BehaelterTyp {
  id: number;
  name: string;
  breiteMm: number;
  hoeheMm: number;
  tiefeMm: number;
  drehbar: boolean;
}

export type PlatzAntwort =
  | { art: "platz"; boden: string; startMm: number; gedreht: boolean; reserviertBis: string; text: string }
  | { art: "zusammenschieben"; boden: string; freiMm: number; text: string }
  | { art: "kein_platz"; text: string };
