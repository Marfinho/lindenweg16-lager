import { EventEmitter } from "node:events";
import { einmal } from "../einmal";
import type { GeraeteStatus } from "../mqtt/client";
import type { Segment } from "../mqtt/ledState";

/** Live-Zustand der Wiegestation, nur im Speicher. */
export interface StationLive {
  zustand: string;
  gewichtG: number;
  stabil: boolean;
  behaelterId: string | null;
  zeit: number;
}

export type LiveEreignis =
  | { typ: "station"; daten: StationLive }
  | { typ: "geraete"; daten: GeraeteStatus }
  | { typ: "pick"; daten: { picklisteId: number } }
  | { typ: "hinweis"; daten: { text: string; art: "info" | "ok" | "warnung" | "fehler" } }
  | { typ: "behaelter"; daten: { behaelterId: string } }
  | { typ: "leds"; daten: LedLive };

/** Was der Hub dem Regal gerade anzeigen lässt (für die Regal-Ansicht). */
export interface LedLive {
  segmente: (Segment & { schluessel: string })[];
  jetzt: number;
}

export class LiveBus extends EventEmitter {
  letzte: StationLive | null = null;
  letzteGeraete: GeraeteStatus | null = null;

  constructor() {
    super();
    this.setMaxListeners(100);
  }

  station(d: Omit<StationLive, "zeit">) {
    const vorher = this.letzte;
    this.letzte = { ...d, zeit: Date.now() };
    this.emit("ereignis", { typ: "station", daten: this.letzte } satisfies LiveEreignis);
    if (d.behaelterId && d.behaelterId !== vorher?.behaelterId) this.behaelter(d.behaelterId);
  }

  geraete(d: GeraeteStatus) {
    this.letzteGeraete = d;
    this.emit("ereignis", { typ: "geraete", daten: d } satisfies LiveEreignis);
  }

  pick(picklisteId: number) {
    this.emit("ereignis", { typ: "pick", daten: { picklisteId } } satisfies LiveEreignis);
  }

  behaelter(behaelterId: string) {
    this.emit("ereignis", { typ: "behaelter", daten: { behaelterId } } satisfies LiveEreignis);
  }

  leds(d: LedLive) {
    this.emit("ereignis", { typ: "leds", daten: d } satisfies LiveEreignis);
  }

  hinweis(text: string, art: "info" | "ok" | "warnung" | "fehler" = "info") {
    this.emit("ereignis", { typ: "hinweis", daten: { text, art } } satisfies LiveEreignis);
  }
}

export const liveBus = () => einmal("liveBus", () => new LiveBus());
