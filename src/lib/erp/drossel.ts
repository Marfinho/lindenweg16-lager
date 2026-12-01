/**
 * Globaler Rate-Limiter: höchstens ein ERP-Request pro `abstandMs` (Standard 10 s).
 * Requests laufen nacheinander; interaktive (prio "hoch") überholen Hintergrund-Requests.
 */
export type Prio = "hoch" | "normal";

interface Auftrag {
  prio: Prio;
  nr: number;
  start: () => void;
}

export class Drossel {
  private letzterStart = -Infinity;
  private pauseBis = 0;
  private queue: Auftrag[] = [];
  private laeuft = false;
  private nr = 0;

  constructor(
    public abstandMs = 10_000,
    private jetzt: () => number = Date.now,
    private schlafen: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Nach 429: bis zu diesem Zeitpunkt nichts senden. */
  pausieren(bisMs: number) {
    this.pauseBis = Math.max(this.pauseBis, bisMs);
  }

  /** Wartezeit bis zum nächsten möglichen Request (für die Anzeige). */
  wartezeit(): number {
    return Math.max(0, this.letzterStart + this.abstandMs - this.jetzt(), this.pauseBis - this.jetzt());
  }

  get wartend() {
    return this.queue.length;
  }

  ausfuehren<T>(fn: () => Promise<T>, prio: Prio = "normal"): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        prio,
        nr: ++this.nr,
        start: () => fn().then(resolve, reject),
      });
      this.queue.sort((a, b) => (a.prio === b.prio ? a.nr - b.nr : a.prio === "hoch" ? -1 : 1));
      void this.pumpe();
    });
  }

  private async pumpe() {
    if (this.laeuft) return;
    this.laeuft = true;
    try {
      while (this.queue.length > 0) {
        const warte = this.wartezeit();
        if (warte > 0) await this.schlafen(warte);
        const a = this.queue.shift()!;
        this.letzterStart = this.jetzt();
        a.start();
      }
    } finally {
      this.laeuft = false;
    }
  }
}
