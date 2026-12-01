import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import mqtt from "mqtt";
import { LedBus } from "@/lib/mqtt/client";
import { TOPIC } from "@/lib/mqtt/ledState";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const aedesFactory = require("aedes");

let server: Server;
let url: string;
let broker: { close: (cb: () => void) => void; handle: (s: unknown) => void };

beforeAll(async () => {
  broker = aedesFactory();
  server = createServer(broker.handle as never);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await new Promise<void>((r) => broker.close(r));
});

const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function bis(f: () => boolean, ms = 3000) {
  const ende = Date.now() + ms;
  while (!f()) {
    if (Date.now() > ende) throw new Error("Zeitüberschreitung");
    await warte(20);
  }
}

describe("MQTT mit echtem Broker", () => {
  it("sendet LED-Befehle und nach Regal-Reconnect den kompletten Zustand", async () => {
    const regal = mqtt.connect(url);
    const empfangen: { topic: string; p: Record<string, unknown> }[] = [];
    regal.on("message", (topic, b) => empfangen.push({ topic, p: JSON.parse(b.toString()) }));
    await new Promise<void>((r) => regal.on("connect", () => regal.subscribe("l16/lager/led/#", () => r())));

    const bus = new LedBus();
    bus.start(url);
    await bis(() => bus.status.mqttVerbunden);

    bus.senden(bus.zustand.setze("x", { kette: "A", von: 120, anzahl: 9, farbe: "gruen", modus: "blink", dauerS: 120 }));
    await bis(() => empfangen.length === 1);
    expect(empfangen[0]).toEqual({ topic: TOPIC.set, p: { kette: "A", von: 120, anzahl: 9, farbe: "gruen", modus: "blink", dauer_s: 120 } });

    // Regal meldet sich (retained Last Will offline, dann online)
    regal.publish(TOPIC.regalStatus, "offline", { retain: true });
    await bis(() => bus.status.regal === "offline");
    regal.publish(TOPIC.regalStatus, "online", { retain: true });
    await bis(() => empfangen.length === 3);
    expect(empfangen[1]).toEqual({ topic: TOPIC.clear, p: {} });
    expect(empfangen[2].p).toMatchObject({ kette: "A", von: 120, farbe: "gruen" });

    bus.test("A", 57);
    await bis(() => empfangen.length === 4);
    expect(empfangen[3]).toEqual({ topic: TOPIC.test, p: { kette: "A", index: 57 } });

    bus.stop();
    regal.end(true);
  });
});
