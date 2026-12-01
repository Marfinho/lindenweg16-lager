/** Reine Pick-Planung, ohne DB. */

export interface Vorrat {
  behaelterId: string;
  menge: number; // verfügbar (Bestand minus bereits für andere Listen geplant)
  sektion: string;
  ebene: number;
  startMm: number;
}

export interface PlanPosition {
  positionId: number;
  artikelId: number;
  mengeSoll: number;
}

export interface PlanSchritt {
  positionId: number;
  behaelterId: string | null; // null = Fehlmenge
  mengeSoll: number;
  sektion?: string;
  ebene?: number;
  startMm?: number;
}

/**
 * Reste-Prinzip: Behälter mit der kleinsten Menge zuerst, damit sie leer werden.
 * Reicht ein Behälter nicht, wird auf weitere verteilt. Was fehlt, wird als Fehlmenge-Schritt markiert.
 * Gleiche Menge: kürzerer Laufweg zuerst.
 */
export function planePosition(p: PlanPosition, vorrat: Vorrat[]): PlanSchritt[] {
  const kandidaten = vorrat
    .filter((v) => v.menge > 0)
    .sort((a, b) => a.menge - b.menge || laufwegVergleich(a, b));
  const out: PlanSchritt[] = [];
  let rest = p.mengeSoll;
  for (const v of kandidaten) {
    if (rest <= 0) break;
    const n = Math.min(v.menge, rest);
    out.push({ positionId: p.positionId, behaelterId: v.behaelterId, mengeSoll: n, sektion: v.sektion, ebene: v.ebene, startMm: v.startMm });
    rest -= n;
  }
  if (rest > 0) out.push({ positionId: p.positionId, behaelterId: null, mengeSoll: rest });
  return out;
}

export function laufwegVergleich(a: { sektion: string; ebene: number; startMm: number }, b: { sektion: string; ebene: number; startMm: number }) {
  return a.sektion.localeCompare(b.sektion) || a.ebene - b.ebene || a.startMm - b.startMm;
}

/** Alle Schritte nach Laufweg sortieren, Fehlmengen ans Ende. Mehrere Schritte im selben Behälter bleiben zusammen. */
export function sortiereSchritte(schritte: PlanSchritt[]): PlanSchritt[] {
  return [...schritte].sort((a, b) => {
    if (a.behaelterId == null || b.behaelterId == null) return Number(a.behaelterId == null) - Number(b.behaelterId == null);
    return laufwegVergleich(a as Required<PlanSchritt>, b as Required<PlanSchritt>) || a.behaelterId.localeCompare(b.behaelterId);
  });
}

/**
 * Verteilt eine entnommene Menge auf die Bestellungen einer Position (für order_id der Kommission-Buchungen).
 * bereits: was je Bestellung schon gebucht wurde. Überzählige Teile gehen an die letzte Bestellung.
 */
export function verteileAufBestellungen(
  menge: number,
  herkunft: { order_id: number; menge: number }[],
  bereits: Map<number, number>,
): { orderId: number; menge: number }[] {
  // Herkunft kann dieselbe Bestellung mehrfach enthalten (Set + einzeln): zusammenfassen
  const soll = new Map<number, number>();
  for (const h of herkunft) soll.set(h.order_id, (soll.get(h.order_id) ?? 0) + h.menge);
  const out: { orderId: number; menge: number }[] = [];
  let rest = menge;
  for (const [orderId, s] of soll) {
    if (rest <= 0) break;
    const offen = Math.max(0, s - (bereits.get(orderId) ?? 0));
    const n = Math.min(offen, rest);
    if (n > 0) {
      out.push({ orderId, menge: n });
      rest -= n;
    }
  }
  if (rest > 0 && soll.size > 0) {
    const letzte = [...soll.keys()].pop()!;
    const e = out.find((x) => x.orderId === letzte);
    if (e) e.menge += rest;
    else out.push({ orderId: letzte, menge: rest });
  }
  return out;
}
