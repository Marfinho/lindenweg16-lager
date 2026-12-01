/**
 * Regal-Simulator: hört auf die LED-Topics und zeigt pro Boden eine ASCII-Zeile.
 * Legende: . aus · G/B/Y/R an · g/b/y/r blinkt/pulst · + gedimmt · X Test-LED
 */
import mqtt from "mqtt";

const TOPIC = {
  set: "l16/lager/led/set",
  clear: "l16/lager/led/clear",
  test: "l16/lager/led/test",
  status: "l16/lager/regal/status",
};

interface BodenKonfig {
  id: string;
  kette: string;
  ledStart: number;
  ledAnzahl: number;
  richtung: number;
}

interface Led {
  zeichen: string;
  bis: number | null;
}

const BUCHSTABE: Record<string, string> = { gruen: "G", blau: "B", gelb: "Y", rot: "R" };

export class RegalSim {
  ketten = new Map<string, (Led | null)[]>();
  boeden: BodenKonfig[] = [];
  client: mqtt.MqttClient | null = null;
  private zeichnen: NodeJS.Timeout | null = null;
  private letzteAusgabe = "";

  constructor(private opt: { mqttUrl: string; hubUrl: string; token: string; ausgabe?: (text: string) => void; leise?: boolean }) {}

  private kette(k: string) {
    if (!this.ketten.has(k)) this.ketten.set(k, new Array(600).fill(null));
    return this.ketten.get(k)!;
  }

  async boedenLaden() {
    try {
      const r = await fetch(`${this.opt.hubUrl}/api/station/regal`, { headers: { "x-station-token": this.opt.token } });
      if (r.ok) this.boeden = ((await r.json()) as { boeden: BodenKonfig[] }).boeden;
    } catch {
      // Hub noch nicht da
    }
  }

  start() {
    this.client = mqtt.connect(this.opt.mqttUrl, {
      clientId: "regal-sim",
      username: process.env.MQTT_USER || undefined,
      password: process.env.MQTT_PASS || undefined,
      will: { topic: TOPIC.status, payload: Buffer.from("offline"), retain: true, qos: 1 },
    });
    this.client.on("connect", () => {
      this.client!.subscribe("l16/lager/led/#", { qos: 1 });
      this.client!.publish(TOPIC.status, "online", { retain: true, qos: 1 });
    });
    this.client.on("message", (topic, buf) => this.nachricht(topic, JSON.parse(buf.toString() || "{}")));
    void this.boedenLaden();
    const t = setInterval(() => void this.boedenLaden(), 15_000);
    t.unref();
    this.zeichnen = setInterval(() => this.ausgeben(), 500);
    this.zeichnen.unref();
  }

  stop() {
    this.client?.end(true);
    if (this.zeichnen) clearInterval(this.zeichnen);
  }

  /** Neustart simulieren: alles aus, kurz offline, wieder online (Hub muss neu senden). */
  neustart() {
    for (const k of this.ketten.values()) k.fill(null);
    this.client?.publish(TOPIC.status, "offline", { retain: true, qos: 1 });
    setTimeout(() => this.client?.publish(TOPIC.status, "online", { retain: true, qos: 1 }), 500);
  }

  nachricht(topic: string, p: Record<string, unknown>) {
    const jetzt = Date.now();
    if (topic === TOPIC.set) {
      const k = this.kette(String(p.kette));
      const hell = typeof p.hell === "number" ? p.hell : 255;
      const b = BUCHSTABE[String(p.farbe)] ?? "?";
      const zeichen = hell < 128 ? "+" : p.modus === "an" ? b : b.toLowerCase();
      const bis = typeof p.dauer_s === "number" ? jetzt + p.dauer_s * 1000 : null;
      for (let i = Number(p.von); i < Number(p.von) + Number(p.anzahl); i++) if (i >= 0 && i < k.length) k[i] = { zeichen, bis };
    } else if (topic === TOPIC.clear) {
      if (p.kette == null) for (const k of this.ketten.values()) k.fill(null);
      else {
        const k = this.kette(String(p.kette));
        for (let i = Number(p.von); i < Number(p.von) + Number(p.anzahl); i++) if (i >= 0 && i < k.length) k[i] = null;
      }
    } else if (topic === TOPIC.test) {
      const k = this.kette(String(p.kette));
      k[Number(p.index)] = { zeichen: "X", bis: jetzt + 5000 };
    }
    this.ausgeben();
  }

  /** ASCII-Bild: eine Zeile pro Boden, von links (0 mm) nach rechts. */
  bild(): string {
    const jetzt = Date.now();
    for (const k of this.ketten.values()) for (let i = 0; i < k.length; i++) if (k[i]?.bis != null && k[i]!.bis! <= jetzt) k[i] = null;
    const zeilen: string[] = [];
    const sortiert = [...this.boeden].sort((a, b) => a.id[0].localeCompare(b.id[0]) || Number(b.id.slice(1)) - Number(a.id.slice(1)));
    for (const b of sortiert) {
      const k = this.kette(b.kette);
      let z = "";
      for (let n = 0; n < b.ledAnzahl; n++) {
        const i = b.ledStart + (b.richtung >= 0 ? n : -n);
        z += k[i]?.zeichen ?? ".";
      }
      zeilen.push(`${b.id.padEnd(3)} ${b.kette}|${z}|`);
    }
    if (zeilen.length === 0) {
      // ohne Bodenkonfiguration: rohe Ketten
      for (const [name, k] of this.ketten) zeilen.push(`${name} |${k.slice(0, 96).map((l) => l?.zeichen ?? ".").join("")}|`);
    }
    return zeilen.join("\n");
  }

  private ausgeben() {
    const text = this.bild();
    if (text === this.letzteAusgabe || this.opt.leise) return;
    this.letzteAusgabe = text;
    (this.opt.ausgabe ?? ((t: string) => console.log(`\n[regal]\n${t}`)))(text);
  }
}
