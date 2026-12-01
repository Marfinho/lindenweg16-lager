/**
 * Stations-Simulator: spielt die Wiegestation nach (HTTP an den Hub, Live alle 500 ms,
 * Long-Poll für Befehle vom Tablet, MQTT-Status mit Last Will).
 */
import mqtt from "mqtt";

export interface StationOpt {
  hubUrl: string;
  token: string;
  mqttUrl?: string;
  log?: (text: string) => void;
}

type Info = {
  bekannt: boolean;
  id: string;
  taraG?: number | null;
  inhalt?: { artikelId: number; sku: string; menge: number; stueckgewichtG: number | null }[];
  pick?: { schrittId: number; sku: string; mengeSoll: number; mengeVorher: number; stueckgewichtG: number | null } | null;
  reservierung?: unknown;
  anzeige: string[];
};

export class StationSim {
  gewichtG = 0;
  zustand = "BEREIT";
  behaelterId: string | null = null;
  info: Info | null = null;
  private live: NodeJS.Timeout | null = null;
  private laeuft = false;
  private mq: mqtt.MqttClient | null = null;

  constructor(private o: StationOpt) {}

  private log(t: string) {
    (this.o.log ?? console.log)(t);
  }

  async anfrage<T = Record<string, unknown>>(methode: string, pfad: string, body?: unknown): Promise<{ status: number; daten: T }> {
    const t0 = performance.now();
    const r = await fetch(`${this.o.hubUrl}${pfad}`, {
      method: methode,
      headers: { "x-station-token": this.o.token, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    const daten = (text ? JSON.parse(text) : {}) as T & { anzeige?: string[]; data?: { anzeige?: string[] } };
    const ms = Math.round(performance.now() - t0);
    const anzeige = daten.anzeige ?? daten.data?.anzeige;
    if (anzeige) this.oled(anzeige);
    if (!r.ok) this.log(`[station] ${methode} ${pfad} → ${r.status} ${(daten as { message?: string }).message ?? ""} (${ms} ms)`);
    else this.log(`[station] ${methode} ${pfad} → ${r.status} (${ms} ms)`);
    return { status: r.status, daten };
  }

  oled(z: string[]) {
    const rahmen = "+" + "-".repeat(16) + "+";
    this.log([rahmen, ...z.map((x) => `|${x.padEnd(16)}|`), rahmen].join("\n"));
  }

  start() {
    this.laeuft = true;
    if (this.o.mqttUrl) {
      this.mq = mqtt.connect(this.o.mqttUrl, {
        clientId: "station-sim",
        username: process.env.MQTT_USER || undefined,
        password: process.env.MQTT_PASS || undefined,
        will: { topic: "l16/lager/station/status", payload: Buffer.from("offline"), retain: true, qos: 1 },
      });
      this.mq.on("connect", () => this.mq!.publish("l16/lager/station/status", "online", { retain: true, qos: 1 }));
    }
    this.live = setInterval(() => void this.liveSenden(), 500);
    this.live.unref();
    void this.befehleAbholen();
  }

  stop() {
    this.laeuft = false;
    if (this.live) clearInterval(this.live);
    this.mq?.end(true);
  }

  async liveSenden() {
    try {
      await fetch(`${this.o.hubUrl}/api/station/live`, {
        method: "POST",
        headers: { "x-station-token": this.o.token, "content-type": "application/json" },
        body: JSON.stringify({ zustand: this.zustand, gewichtG: Math.round(this.gewichtG * 10) / 10, stabil: true, behaelterId: this.behaelterId }),
      });
    } catch {
      // Hub nicht erreichbar: OLED bleibt Rückfallebene
    }
  }

  private setze(zustand: string) {
    this.zustand = zustand;
    void this.liveSenden();
  }

  /** Long-Poll: Befehle vom Tablet. */
  private async befehleAbholen() {
    while (this.laeuft) {
      try {
        const r = await fetch(`${this.o.hubUrl}/api/station/befehl`, { headers: { "x-station-token": this.o.token } });
        if (r.status === 200) {
          const { befehl } = (await r.json()) as { befehl: string };
          this.log(`[station] Befehl vom Tablet: ${befehl}`);
          if (befehl === "ok") await this.ok();
          else if (befehl === "abbruch") await this.abbruch();
          else if (befehl === "tara") await this.tara();
        } else if (r.status !== 204) await new Promise((x) => setTimeout(x, 2000));
      } catch {
        await new Promise((x) => setTimeout(x, 2000));
      }
    }
  }

  // ---- Bedienung ----

  async scan(eingabe: string) {
    const id = /^\d+$/.test(eingabe) ? `L16-B-${eingabe.padStart(6, "0")}` : eingabe.toUpperCase();
    this.behaelterId = id;
    const r = await this.anfrage<Info>("GET", `/api/station/behaelter/${id}`);
    this.info = r.daten;
    this.setze(r.daten.pick ? "PICK" : !r.daten.bekannt || r.daten.taraG == null ? "TARA" : "WIEGEN");
    return r.daten;
  }

  async tara() {
    if (!this.behaelterId) return this.log("erst scannen");
    await this.anfrage("POST", `/api/station/behaelter/${this.behaelterId}/tara`, { taraG: this.gewichtG });
    await this.scan(this.behaelterId);
  }

  async referenz(n: number, artikelId?: number) {
    if (!this.behaelterId || this.info?.taraG == null) return this.log("erst scannen und tarieren");
    const netto = this.gewichtG - this.info.taraG;
    await this.anfrage("POST", `/api/station/behaelter/${this.behaelterId}/referenz`, { artikelId, stueckgewichtG: netto / n, referenzN: n });
    await this.scan(this.behaelterId);
  }

  async wiegen(aktion: "bestand" | "inventur" | "pick") {
    if (!this.behaelterId) return this.log("erst scannen");
    const r = await this.anfrage("POST", `/api/station/behaelter/${this.behaelterId}/wiegung`, { bruttoG: this.gewichtG, aktion });
    await this.scan(this.behaelterId);
    return r;
  }

  async platz() {
    if (!this.behaelterId) return this.log("erst scannen");
    this.setze("PLATZ");
    return this.anfrage("POST", "/api/station/platz/suche", { behaelterId: this.behaelterId });
  }

  async ok() {
    if (!this.behaelterId) return;
    if (this.zustand === "PLATZ") {
      await this.anfrage("POST", "/api/station/platz/bestaetigen", { behaelterId: this.behaelterId });
      this.setze("BEREIT");
    } else if (this.zustand === "PICK") {
      await this.wiegen("pick");
    } else if (this.zustand === "TARA") {
      await this.tara();
    } else {
      await this.wiegen("bestand");
    }
  }

  async abbruch() {
    if (this.zustand === "PLATZ" && this.behaelterId) await this.anfrage("POST", "/api/station/platz/freigeben", { behaelterId: this.behaelterId });
    this.behaelterId = null;
    this.info = null;
    this.gewichtG = 0;
    this.setze("BEREIT");
  }

  /** Waage: n Stück (bezogen auf das Stückgewicht des einzigen Artikels) auflegen bzw. entnehmen. */
  stueck(delta: number) {
    const sg = this.info?.pick?.stueckgewichtG ?? this.info?.inhalt?.[0]?.stueckgewichtG;
    if (!sg) return this.log("Stückgewicht unbekannt");
    this.gewichtG += delta * sg;
    this.log(`[waage] ${this.gewichtG.toFixed(1)} g`);
  }
}
