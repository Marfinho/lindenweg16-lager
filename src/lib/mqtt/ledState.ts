/**
 * LED-Zustand pro Kette im Speicher.
 * Jede Anzeige ist ein benanntes Segment (z. B. "pick:12", "platz:L16-B-000123").
 * Beim Löschen eines Segments werden überlappende Segmente neu gesendet, damit nichts verloren geht.
 * Nach einem Reconnect des Regals sendet der Hub den kompletten Zustand erneut.
 */

export type Farbe = "gruen" | "blau" | "gelb" | "rot";
export type Modus = "an" | "blink" | "puls";

export const TOPIC = {
  set: "l16/lager/led/set",
  clear: "l16/lager/led/clear",
  test: "l16/lager/led/test",
  regalStatus: "l16/lager/regal/status",
  stationStatus: "l16/lager/station/status",
} as const;

export interface Segment {
  kette: string;
  von: number;
  anzahl: number;
  farbe: Farbe;
  modus: Modus;
  /** Helligkeit 0–255, optional (255 = voll). Für "gedimmt" bei weiteren Pick-Schritten. */
  hell?: number;
  /** Ablaufzeitpunkt in ms (Epoch). Ohne: bleibt bis zum Löschen. */
  bisMs?: number;
  /** Höhere Priorität wird zuletzt gesendet und liegt damit oben. */
  prio?: number;
}

export interface Nachricht {
  topic: string;
  payload: Record<string, unknown>;
}

interface Eintrag extends Segment {
  schluessel: string;
  nr: number;
}

const ueberlappt = (a: { kette: string; von: number; anzahl: number }, b: { kette: string; von: number; anzahl: number }) =>
  a.kette === b.kette && a.von < b.von + b.anzahl && b.von < a.von + a.anzahl;

export class LedZustand {
  private segmente = new Map<string, Eintrag>();
  private zaehler = 0;

  constructor(private jetzt: () => number = Date.now) {}

  private setNachricht(s: Eintrag): Nachricht {
    const payload: Record<string, unknown> = { kette: s.kette, von: s.von, anzahl: s.anzahl, farbe: s.farbe, modus: s.modus };
    if (s.hell != null && s.hell < 255) payload.hell = s.hell;
    if (s.bisMs != null) payload.dauer_s = Math.max(1, Math.ceil((s.bisMs - this.jetzt()) / 1000));
    return { topic: TOPIC.set, payload };
  }

  private sortiert(liste: Eintrag[]) {
    return [...liste].sort((a, b) => (a.prio ?? 0) - (b.prio ?? 0) || a.nr - b.nr);
  }

  /** Segment setzen oder ersetzen. */
  setze(schluessel: string, s: Omit<Segment, "bisMs"> & { dauerS?: number }): Nachricht[] {
    const raus: Nachricht[] = [];
    if (this.segmente.has(schluessel)) raus.push(...this.loesche(schluessel));
    const e: Eintrag = {
      ...s,
      bisMs: s.dauerS ? this.jetzt() + s.dauerS * 1000 : undefined,
      schluessel,
      nr: ++this.zaehler,
    };
    delete (e as { dauerS?: number }).dauerS;
    this.segmente.set(schluessel, e);
    // Segmente mit höherer Priorität, die überlappen, wieder obenauf legen
    const drueber = this.sortiert([...this.segmente.values()].filter((x) => x !== e && (x.prio ?? 0) > (e.prio ?? 0) && ueberlappt(x, e)));
    raus.push(this.setNachricht(e), ...drueber.map((x) => this.setNachricht(x)));
    return raus;
  }

  /** Segment entfernen: Bereich löschen und überlappende Segmente wiederherstellen. */
  loesche(schluessel: string): Nachricht[] {
    const e = this.segmente.get(schluessel);
    if (!e) return [];
    this.segmente.delete(schluessel);
    const raus: Nachricht[] = [{ topic: TOPIC.clear, payload: { kette: e.kette, von: e.von, anzahl: e.anzahl } }];
    const rest = this.sortiert([...this.segmente.values()].filter((x) => ueberlappt(x, e)));
    raus.push(...rest.map((x) => this.setNachricht(x)));
    return raus;
  }

  /** Alle Segmente mit diesem Präfix entfernen. */
  loeschePraefix(praefix: string): Nachricht[] {
    const raus: Nachricht[] = [];
    for (const k of [...this.segmente.keys()]) if (k.startsWith(praefix)) raus.push(...this.loesche(k));
    return raus;
  }

  /** Alles aus. */
  alleLoeschen(): Nachricht[] {
    this.segmente.clear();
    return [{ topic: TOPIC.clear, payload: {} }];
  }

  /** Abgelaufene Segmente entfernen. */
  ablaufen(): Nachricht[] {
    const t = this.jetzt();
    const raus: Nachricht[] = [];
    for (const e of [...this.segmente.values()]) if (e.bisMs != null && e.bisMs <= t) raus.push(...this.loesche(e.schluessel));
    return raus;
  }

  /** Kompletter Zustand nach Reconnect: erst alles aus, dann alle gültigen Segmente. */
  alleSenden(): Nachricht[] {
    const t = this.jetzt();
    for (const e of [...this.segmente.values()]) if (e.bisMs != null && e.bisMs <= t) this.segmente.delete(e.schluessel);
    return [{ topic: TOPIC.clear, payload: {} }, ...this.sortiert([...this.segmente.values()]).map((e) => this.setNachricht(e))];
  }

  hat(schluessel: string) {
    return this.segmente.has(schluessel);
  }

  liste(): (Segment & { schluessel: string })[] {
    return this.sortiert([...this.segmente.values()]).map(({ nr: _n, ...rest }) => rest);
  }
}
