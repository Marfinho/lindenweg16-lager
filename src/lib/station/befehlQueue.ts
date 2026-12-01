import { einmal } from "../einmal";

export type StationBefehl = "ok" | "abbruch" | "tara";

interface Eintrag {
  befehl: StationBefehl;
  zeit: number;
  daten?: Record<string, unknown>;
}

/** Befehle vom Tablet an die Station, abgeholt per Long-Poll. Unabgeholte Befehle verfallen nach 30 s. */
export class BefehlQueue {
  private queue: Eintrag[] = [];
  private wartende: ((e: Eintrag | null) => void)[] = [];

  constructor(private verfallMs = 30_000) {}

  senden(befehl: StationBefehl, daten?: Record<string, unknown>) {
    const e: Eintrag = { befehl, zeit: Date.now(), daten };
    const w = this.wartende.shift();
    if (w) w(e);
    else this.queue.push(e);
  }

  /** Wartet bis zu `timeoutMs` auf einen Befehl. */
  abholen(timeoutMs: number, signal?: AbortSignal): Promise<Eintrag | null> {
    const t = Date.now();
    this.queue = this.queue.filter((e) => t - e.zeit < this.verfallMs);
    const sofort = this.queue.shift();
    if (sofort) return Promise.resolve(sofort);
    return new Promise((resolve) => {
      const fertig = (e: Eintrag | null) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abbruch);
        resolve(e);
      };
      const abbruch = () => {
        this.wartende = this.wartende.filter((w) => w !== fertig);
        fertig(null);
      };
      const timer = setTimeout(abbruch, timeoutMs);
      signal?.addEventListener("abort", abbruch);
      this.wartende.push(fertig);
    });
  }
}

export const befehlQueue = () => einmal("befehlQueue", () => new BefehlQueue());
