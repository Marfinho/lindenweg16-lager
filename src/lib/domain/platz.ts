import { ABSTAND_MM } from "./konstanten";

export interface BodenGeo {
  id: string;
  sektion: string;
  ebene: number;
  laengeMm: number;
  hoeheMm: number;
  tiefeMm: number;
  zone: string | null;
}

export interface Masse {
  breiteMm: number;
  hoeheMm: number;
  tiefeMm: number;
  drehbar: boolean;
}

/** Belegter Bereich auf einem Boden: [startMm, startMm + breiteMm). */
export interface Belegung {
  bodenId: string;
  startMm: number;
  breiteMm: number;
}

export interface Luecke {
  startMm: number;
  endeMm: number; // exklusiv
  linksNachbar: boolean;
  rechtsNachbar: boolean;
}

export interface PlatzTreffer {
  art: "platz";
  bodenId: string;
  startMm: number;
  gedreht: boolean;
  breiteMm: number; // effektive Breite auf dem Boden
  lueckeMm: number;
}

export interface ZusammenschiebenVorschlag {
  art: "zusammenschieben";
  bodenId: string;
  freiMm: number; // Summe der Lücken
  breiteMm: number;
  gedreht: boolean;
}

export interface KeinPlatz {
  art: "kein_platz";
  grund: string;
}

export type PlatzErgebnis = PlatzTreffer | ZusammenschiebenVorschlag | KeinPlatz;

/** Freie Lücken eines Bodens aus den belegten Bereichen. Überlappungen werden zusammengefasst. */
export function luecken(laengeMm: number, belegt: { startMm: number; breiteMm: number }[]): Luecke[] {
  const iv = belegt
    .map((b) => ({ s: Math.max(0, b.startMm), e: Math.min(laengeMm, b.startMm + b.breiteMm) }))
    .filter((b) => b.e > b.s)
    .sort((a, b) => a.s - b.s);

  const merged: { s: number; e: number }[] = [];
  for (const b of iv) {
    const last = merged[merged.length - 1];
    if (last && b.s <= last.e) last.e = Math.max(last.e, b.e);
    else merged.push({ ...b });
  }

  const out: Luecke[] = [];
  let pos = 0;
  for (let i = 0; i < merged.length; i++) {
    if (merged[i].s > pos) {
      out.push({ startMm: pos, endeMm: merged[i].s, linksNachbar: i > 0, rechtsNachbar: true });
    }
    pos = merged[i].e;
  }
  if (pos < laengeMm) {
    out.push({ startMm: pos, endeMm: laengeMm, linksNachbar: merged.length > 0, rechtsNachbar: false });
  }
  return out;
}

/**
 * Prüft, ob ein Behälter der Breite b in die Lücke passt, und liefert die Startposition.
 * Zu jedem Nachbarbehälter bleiben ABSTAND_MM frei, zur Bodenkante nicht.
 * Mit mindestens einem Nachbarn heißt das: Lücke >= Breite + 10 mm (bei zwei Nachbarn + 20 mm).
 */
export function passtInLuecke(l: Luecke, breiteMm: number): number | null {
  const links = l.linksNachbar ? ABSTAND_MM : 0;
  const rechts = l.rechtsNachbar ? ABSTAND_MM : 0;
  if (l.endeMm - l.startMm >= breiteMm + links + rechts) return l.startMm + links;
  return null;
}

/** Mögliche Ausrichtungen eines Behälters auf einem Boden (Breite entlang der Bodenkante). */
export function ausrichtungen(m: Masse, boden: BodenGeo): { breiteMm: number; gedreht: boolean }[] {
  const out: { breiteMm: number; gedreht: boolean }[] = [];
  if (m.hoeheMm > boden.hoeheMm) return out;
  if (m.tiefeMm <= boden.tiefeMm) out.push({ breiteMm: m.breiteMm, gedreht: false });
  if (m.drehbar && m.breiteMm !== m.tiefeMm && m.breiteMm <= boden.tiefeMm) {
    out.push({ breiteMm: m.tiefeMm, gedreht: true });
  }
  return out;
}

/**
 * Best Fit: kleinste passende Lücke über alle Böden.
 * Gleichstand: Zone des Artikels zuerst, dann niedrigere Ebene, dann ungedreht, dann Boden-ID.
 * Ohne Treffer: Vorschlag "zusammenschieben" für einen Boden, auf dem die Summe der Lücken reicht.
 */
export function findePlatz(
  m: Masse,
  boeden: BodenGeo[],
  belegt: Belegung[],
  zone: string | null = null,
): PlatzErgebnis {
  const kandidaten: (PlatzTreffer & { zoneOk: boolean; ebene: number })[] = [];
  const zusammen: (ZusammenschiebenVorschlag & { rest: number; zoneOk: boolean; ebene: number })[] = [];
  let irgendeinePassendeGeometrie = false;

  for (const boden of boeden) {
    const auf = belegt.filter((b) => b.bodenId === boden.id);
    const ls = luecken(boden.laengeMm, auf);
    const zoneOk = zone != null && boden.zone === zone;

    for (const a of ausrichtungen(m, boden)) {
      irgendeinePassendeGeometrie = true;
      for (const l of ls) {
        const start = passtInLuecke(l, a.breiteMm);
        if (start != null) {
          kandidaten.push({
            art: "platz",
            bodenId: boden.id,
            startMm: start,
            gedreht: a.gedreht,
            breiteMm: a.breiteMm,
            lueckeMm: l.endeMm - l.startMm,
            zoneOk,
            ebene: boden.ebene,
          });
        }
      }
      // Zusammenschieben: alle Behälter links bündig mit Abstand, passt der neue dann hinten dran?
      const n = auf.length;
      const summeBreiten = auf.reduce((s, b) => s + b.breiteMm, 0);
      const benoetigt = summeBreiten + a.breiteMm + ABSTAND_MM * n;
      if (benoetigt <= boden.laengeMm) {
        zusammen.push({
          art: "zusammenschieben",
          bodenId: boden.id,
          freiMm: ls.reduce((s, l) => s + (l.endeMm - l.startMm), 0),
          breiteMm: a.breiteMm,
          gedreht: a.gedreht,
          rest: boden.laengeMm - benoetigt,
          zoneOk,
          ebene: boden.ebene,
        });
      }
    }
  }

  if (kandidaten.length > 0) {
    kandidaten.sort(
      (x, y) =>
        x.lueckeMm - y.lueckeMm ||
        Number(y.zoneOk) - Number(x.zoneOk) ||
        x.ebene - y.ebene ||
        Number(x.gedreht) - Number(y.gedreht) ||
        x.bodenId.localeCompare(y.bodenId) ||
        x.startMm - y.startMm,
    );
    const { zoneOk: _z, ebene: _e, ...t } = kandidaten[0];
    return t;
  }

  if (zusammen.length > 0) {
    zusammen.sort(
      (x, y) =>
        x.rest - y.rest ||
        Number(y.zoneOk) - Number(x.zoneOk) ||
        x.ebene - y.ebene ||
        x.bodenId.localeCompare(y.bodenId),
    );
    const { rest: _r, zoneOk: _z, ebene: _e, ...v } = zusammen[0];
    return v;
  }

  return {
    art: "kein_platz",
    grund: irgendeinePassendeGeometrie ? "Kein Boden hat genug freie Länge" : "Behälter zu hoch oder zu tief für alle Böden",
  };
}
