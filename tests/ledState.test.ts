import { describe, expect, it } from "vitest";
import { LedZustand, TOPIC } from "@/lib/mqtt/ledState";

describe("LedZustand", () => {
  it("setzen erzeugt led/set mit dauer_s", () => {
    let t = 1_000_000;
    const z = new LedZustand(() => t);
    const n = z.setze("a", { kette: "A", von: 120, anzahl: 9, farbe: "gruen", modus: "blink", dauerS: 120 });
    expect(n).toEqual([{ topic: TOPIC.set, payload: { kette: "A", von: 120, anzahl: 9, farbe: "gruen", modus: "blink", dauer_s: 120 } }]);
  });

  it("löschen stellt überlappende Segmente wieder her", () => {
    const z = new LedZustand(() => 0);
    z.setze("weit", { kette: "A", von: 0, anzahl: 48, farbe: "gelb", modus: "an" });
    z.setze("eng", { kette: "A", von: 10, anzahl: 5, farbe: "blau", modus: "blink" });
    z.setze("andere", { kette: "B", von: 10, anzahl: 5, farbe: "rot", modus: "an" });
    const n = z.loesche("eng");
    expect(n[0]).toEqual({ topic: TOPIC.clear, payload: { kette: "A", von: 10, anzahl: 5 } });
    expect(n.slice(1).map((x) => x.payload.farbe)).toEqual(["gelb"]);
  });

  it("Segment mit höherer Priorität bleibt oben", () => {
    const z = new LedZustand(() => 0);
    z.setze("aktiv", { kette: "A", von: 10, anzahl: 5, farbe: "blau", modus: "blink", prio: 2 });
    const n = z.setze("gedimmt", { kette: "A", von: 0, anzahl: 48, farbe: "blau", modus: "an", hell: 40, prio: 1 });
    expect(n.map((x) => x.payload.modus)).toEqual(["an", "blink"]);
    expect(n[0].payload.hell).toBe(40);
  });

  it("abgelaufene Segmente werden gelöscht", () => {
    let t = 0;
    const z = new LedZustand(() => t);
    z.setze("a", { kette: "A", von: 0, anzahl: 3, farbe: "blau", modus: "an", dauerS: 60 });
    t = 59_000;
    expect(z.ablaufen()).toEqual([]);
    t = 60_000;
    expect(z.ablaufen()[0].topic).toBe(TOPIC.clear);
    expect(z.hat("a")).toBe(false);
  });

  it("alleSenden nach Reconnect: erst clear {}, dann alle Segmente mit Restdauer", () => {
    let t = 0;
    const z = new LedZustand(() => t);
    z.setze("a", { kette: "A", von: 0, anzahl: 3, farbe: "blau", modus: "an", dauerS: 60 });
    z.setze("b", { kette: "B", von: 5, anzahl: 3, farbe: "gruen", modus: "blink" });
    t = 20_000;
    const n = z.alleSenden();
    expect(n[0]).toEqual({ topic: TOPIC.clear, payload: {} });
    expect(n.slice(1).map((x) => [x.payload.kette, x.payload.dauer_s])).toEqual([["A", 40], ["B", undefined]]);
  });

  it("Präfix löschen", () => {
    const z = new LedZustand(() => 0);
    z.setze("pick:1:aktiv", { kette: "A", von: 0, anzahl: 3, farbe: "blau", modus: "blink" });
    z.setze("pick:1:s5", { kette: "A", von: 10, anzahl: 3, farbe: "blau", modus: "an" });
    z.setze("pick:2:aktiv", { kette: "A", von: 20, anzahl: 3, farbe: "blau", modus: "blink" });
    z.loeschePraefix("pick:1:");
    expect(z.liste().map((s) => s.schluessel)).toEqual(["pick:2:aktiv"]);
  });
});
