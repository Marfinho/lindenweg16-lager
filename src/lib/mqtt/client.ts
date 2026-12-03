import mqtt, { type MqttClient } from "mqtt";
import { einmal } from "../einmal";
import { LedZustand, TOPIC, type Nachricht } from "./ledState";
import { liveBus } from "../station/liveBus";

export interface GeraeteStatus {
  mqttVerbunden: boolean;
  regal: "online" | "offline" | "unbekannt";
  station: "online" | "offline" | "unbekannt";
}

/** Sendet LED-Nachrichten. Ohne Verbindung werden sie verworfen; der Zustand bleibt erhalten und wird nach dem Reconnect gesendet. */
export class LedBus {
  readonly zustand = new LedZustand();
  readonly status: GeraeteStatus = { mqttVerbunden: false, regal: "unbekannt", station: "unbekannt" };
  private client: MqttClient | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** Für Tests und Simulator: alle gesendeten Nachrichten mitschneiden. */
  mitschnitt: Nachricht[] | null = null;

  start(url = process.env.MQTT_URL) {
    if (this.client || !url) return;
    this.client = mqtt.connect(url, {
      username: process.env.MQTT_USER || undefined,
      password: process.env.MQTT_PASS || undefined,
      clientId: `lager-hub-${process.pid}`,
      reconnectPeriod: 2000,
      connectTimeout: 5000,
    });
    this.client.on("connect", () => {
      this.status.mqttVerbunden = true;
      this.client!.subscribe([TOPIC.regalStatus, TOPIC.stationStatus], { qos: 1 });
      this.melden();
    });
    this.client.on("close", () => {
      if (this.status.mqttVerbunden) {
        this.status.mqttVerbunden = false;
        this.melden();
      }
    });
    this.client.on("error", (e) => console.warn("[mqtt]", e.message));
    this.client.on("message", (topic, buf) => this.nachricht(topic, buf.toString().trim()));
    this.timer = setInterval(() => this.senden(this.zustand.ablaufen()), 1000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.client?.end(true);
    this.client = null;
  }

  /** Statusmeldungen der Geräte (Last Will, retained). */
  nachricht(topic: string, text: string) {
    const wert = text === "online" ? "online" : "offline";
    if (topic === TOPIC.regalStatus) {
      const vorher = this.status.regal;
      this.status.regal = wert;
      // Regal wieder da: kompletten Zustand erneut senden
      if (wert === "online" && vorher !== "online") this.senden(this.zustand.alleSenden());
    } else if (topic === TOPIC.stationStatus) {
      this.status.station = wert;
    }
    this.melden();
  }

  private melden() {
    liveBus().geraete({ ...this.status });
  }

  senden(nachrichten: Nachricht[]) {
    for (const n of nachrichten) {
      this.mitschnitt?.push(n);
      if (this.client?.connected) this.client.publish(n.topic, JSON.stringify(n.payload), { qos: 1 });
    }
    if (nachrichten.length) this.ledsMelden();
  }

  /** Aktueller LED-Zustand für die Regal-Ansicht. */
  leds() {
    return { segmente: this.zustand.liste(), jetzt: Date.now() };
  }

  private meldeTimer: NodeJS.Timeout | null = null;
  /** LED-Änderungen gebündelt (50 ms) an die Ansicht melden. */
  private ledsMelden() {
    if (this.meldeTimer) return;
    this.meldeTimer = setTimeout(() => {
      this.meldeTimer = null;
      liveBus().leds(this.leds());
    }, 50);
    this.meldeTimer.unref?.();
  }

  test(kette: string, index: number) {
    this.senden([{ topic: TOPIC.test, payload: { kette, index } }]);
  }
}

export const ledBus = () => einmal("ledBus", () => new LedBus());
