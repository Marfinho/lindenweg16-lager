import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { LedBus } from "@/lib/mqtt/client";
import { liveBus, type LiveEreignis } from "@/lib/station/liveBus";
import { gestapelt, gleichmaessig, ledAnzeige, ledPositionen, lichteHoehen, pruefeSektion, segmentZweck, STANDARD_SEKTION } from "@/lib/domain/regal";
import { aufbauSpeichern, geometrie, regalAufbau, type AufbauEingabe } from "@/lib/services/regal";
import { regalBild } from "@/lib/services/uebersicht";
import { FachFehler } from "@/lib/fehler";
import { artikel, behaelter, boden, leeren } from "./helfer";

const sektion = (id: string, hoehen: (number | { id?: string; h: number })[], over: Partial<AufbauEingabe["sektionen"][number]> = {}) => ({
  id,
  reihenfolge: 0,
  breiteMm: 790,
  tiefeMm: 300,
  hoeheMm: 1790,
  bodenStaerkeMm: 20,
  obenFreiMm: 400,
  boeden: hoehen.map((x) => (typeof x === "number" ? { hoeheUeberBodenMm: x } : { id: x.id, hoeheUeberBodenMm: x.h })),
  ...over,
});

describe("Regal-Geometrie (rein)", () => {
  it("lichte Höhe bis zur Unterkante des nächsten Bodens, oben obenFrei", () => {
    expect(lichteHoehen({ bodenStaerkeMm: 20, obenFreiMm: 400 }, [100, 450, 800])).toEqual([330, 330, 400]);
  });

  it("prüft zu dichte Böden und Böden über dem Seitenteil", () => {
    expect(pruefeSektion("A", STANDARD_SEKTION, [100, 450])).toEqual([]);
    expect(pruefeSektion("A", STANDARD_SEKTION, [100, 140]).join()).toMatch(/zu dicht/);
    expect(pruefeSektion("A", { ...STANDARD_SEKTION, hoeheMm: 1240 }, [100, 1300]).join()).toMatch(/über dem Seitenteil/);
  });

  it("gleichmäßig: unten 100 mm, oben bündig mit dem Seitenteil", () => {
    expect(gleichmaessig({ hoeheMm: 1240, bodenStaerkeMm: 20 }, 4)).toEqual([100, 473, 847, 1220]);
    expect(gestapelt([{ hoeheMm: 300 }, { hoeheMm: 200 }], 20)).toEqual([100, 420]);
  });

  it("LED-Positionen vorwärts und rückwärts, mit Offset", () => {
    const vor = ledPositionen({ ledKette: "A", ledStart: 0, ledAnzahl: 48, offsetMm: 8, richtung: 1 });
    expect(vor[0]).toEqual({ index: 0, mm: 8 });
    expect(vor[1]).toEqual({ index: 1, mm: 24.7 });
    const rueck = ledPositionen({ ledKette: "B", ledStart: 47, ledAnzahl: 48, offsetMm: 8, richtung: -1 });
    expect(rueck[0]).toEqual({ index: 47, mm: 8 });
    expect(rueck[1]).toEqual({ index: 46, mm: 24.7 });
    expect(rueck.at(-1)!.index).toBe(0);
  });

  it("ledAnzeige: zuletzt gesendetes Segment gewinnt, abgelaufene zählen nicht", () => {
    const segs = [
      { schluessel: "zusammen:X", kette: "A", von: 0, anzahl: 48, farbe: "gelb", modus: "puls" },
      { schluessel: "pick:1:aktiv", kette: "A", von: 10, anzahl: 5, farbe: "blau", modus: "blink" },
      { schluessel: "zeigen:Y", kette: "A", von: 12, anzahl: 2, farbe: "blau", modus: "an", bisMs: 1000 },
    ];
    expect(ledAnzeige(segs, "A", 3, 2000)?.farbe).toBe("gelb");
    expect(ledAnzeige(segs, "A", 12, 500)?.schluessel).toBe("zeigen:Y");
    expect(ledAnzeige(segs, "A", 12, 2000)?.schluessel).toBe("pick:1:aktiv");
    expect(ledAnzeige(segs, "B", 12, 2000)).toBeNull();
    expect(segmentZweck("pick:7:s3")).toBe("Pickliste 7: weiterer Schritt");
  });

  it("ohne gespeicherte Sektion: Maße aus den Böden, Höhen gestapelt", () => {
    const b = (id: string, ebene: number) => ({ id, sektion: "A", ebene, laengeMm: 800, hoeheMm: 300, tiefeMm: 300, zone: null, ledKette: "A", ledStart: 0, ledAnzahl: 48, offsetMm: 0, richtung: 1, hoeheUeberBodenMm: null });
    const [s] = geometrie([], [b("A2", 2), b("A1", 1)]);
    expect(s).toMatchObject({ sektion: "A", gespeichert: false, breiteMm: 800, hoeheMm: 740 });
    expect(s.boeden.map((x) => [x.id, x.hoeheUeberBodenMm, x.geschaetzt])).toEqual([
      ["A2", 420, true],
      ["A1", 100, true],
    ]);
  });
});

describe("Regalaufbau speichern", () => {
  beforeEach(async () => {
    await leeren();
  });

  it("legt Sektionen und Böden an, berechnet Maße und schlägt LEDs vor", async () => {
    const r = await aufbauSpeichern({ sektionen: [sektion("A", [800, 100, 450]), { ...sektion("B", [100, 600]), reihenfolge: 1, breiteMm: 400 }] });
    expect(r.neu).toEqual(["A1", "A2", "A3", "B1", "B2"]);
    const boeden = await prisma.boden.findMany({ orderBy: { id: "asc" } });
    expect(boeden.map((b) => [b.id, b.ebene, b.hoeheUeberBodenMm, b.hoeheMm, b.laengeMm])).toEqual([
      ["A1", 1, 100, 330, 790],
      ["A2", 2, 450, 330, 790],
      ["A3", 3, 800, 400, 790],
      ["B1", 1, 100, 480, 400],
      ["B2", 2, 600, 400, 400],
    ]);
    // LED-Vorschlag: auf Kette A hintereinander, 790 mm ≈ 47 LEDs
    expect(boeden.map((b) => b.ledStart)).toEqual([0, 47, 94, 141, 165]);
    const aufbau = await regalAufbau();
    expect(aufbau.map((s) => s.sektion)).toEqual(["A", "B"]);
    expect(aufbau[0].boeden[0].id).toBe("A3"); // oben zuerst
  });

  it("Boden unter einem belegten einfügen: Nummern rücken, Behälter, Reservierung und LEDs wandern mit", async () => {
    await boden("A1", { hoeheUeberBodenMm: 400, ledStart: 100, offsetMm: 12 });
    await boden("A2", { hoeheUeberBodenMm: 800 });
    await artikel(812, "MFA");
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A1", startMm: 0, inhalt: { create: { artikelId: 812, menge: 3 } } });
    await behaelter("L16-B-000002", { reserviertBodenId: "A2", reserviertStartMm: 300, reserviertBis: new Date(Date.now() + 60_000) });

    const r = await aufbauSpeichern({ sektionen: [sektion("A", [{ id: "A1", h: 400 }, { id: "A2", h: 800 }, 100])] });
    expect(r.umbenannt).toEqual([
      { von: "A1", nach: "A2" },
      { von: "A2", nach: "A3" },
    ]);
    expect(r.neu).toEqual(["A1"]);
    const b1 = await prisma.behaelter.findUnique({ where: { id: "L16-B-000001" } });
    expect(b1?.bodenId).toBe("A2");
    expect((await prisma.behaelter.findUnique({ where: { id: "L16-B-000002" } }))?.reserviertBodenId).toBe("A3");
    const a2 = await prisma.boden.findUnique({ where: { id: "A2" } });
    expect(a2).toMatchObject({ ledStart: 100, offsetMm: 12, hoeheUeberBodenMm: 400, ebene: 2 });
    // ERP erfährt den neuen Platz beim nächsten Sync
    expect(await prisma.ortGeaendert.findUnique({ where: { artikelId: 812 } })).not.toBeNull();
  });

  it("belegten Boden entfernen wird abgelehnt", async () => {
    await boden("A1", { hoeheUeberBodenMm: 100 });
    await boden("A2", { hoeheUeberBodenMm: 500 });
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A2", startMm: 0 });
    const e = await aufbauSpeichern({ sektionen: [sektion("A", [{ id: "A1", h: 100 }])] }).catch((x) => x);
    expect(e).toBeInstanceOf(FachFehler);
    expect(e.status).toBe(409);
    expect(e.message).toMatch(/A2 fällt weg/);
    expect(await prisma.boden.count()).toBe(2);
  });

  it("Behälter passt nicht mehr (Höhe, Breite) wird abgelehnt", async () => {
    await boden("A1", { hoeheUeberBodenMm: 100 });
    await boden("A2", { hoeheUeberBodenMm: 500 });
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A1", startMm: 500 }); // 200 breit, 150 hoch
    const hoehe = await aufbauSpeichern({ sektionen: [sektion("A", [{ id: "A1", h: 100 }, { id: "A2", h: 240 }])] }).catch((x) => x);
    expect(hoehe.message).toMatch(/höher \(150 mm\) als die neue lichte Höhe \(120 mm\)/);
    const breite = await aufbauSpeichern({ sektionen: [sektion("A", [{ id: "A1", h: 100 }, { id: "A2", h: 500 }], { breiteMm: 600 })] }).catch((x) => x);
    expect(breite.message).toMatch(/ragt über die neue Breite/);
  });

  it("ungültige Eingabe: doppelte Sektion, zu dichte Böden", async () => {
    const e = await aufbauSpeichern({ sektionen: [sektion("A", [100, 130]), sektion("A", [])] }).catch((x) => x);
    expect(e.status).toBe(400);
    expect(e.data.fehler.join()).toMatch(/doppelt/);
    expect(e.data.fehler.join()).toMatch(/zu dicht/);
  });

  it("Regalbild enthält Geometrie und Behälter", async () => {
    await aufbauSpeichern({ sektionen: [sektion("A", [100, 450])] });
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A1", startMm: 40 });
    const [s] = await regalBild();
    expect(s).toMatchObject({ sektion: "A", hoeheMm: 1790, bodenStaerkeMm: 20, gespeichert: true });
    expect(s.boeden[1]).toMatchObject({ id: "A1", hoeheUeberBodenMm: 100, hoeheMm: 330 });
    expect(s.boeden[1].behaelter[0]).toMatchObject({ id: "L16-B-000001", startMm: 40, breiteMm: 200, hoeheMm: 150 });
  });
});

describe("LED-Zustand live an die Ansicht", () => {
  it("meldet Änderungen gebündelt über den LiveBus", async () => {
    const bus = new LedBus();
    const ereignisse: LiveEreignis[] = [];
    const h = (e: LiveEreignis) => e.typ === "leds" && ereignisse.push(e);
    liveBus().on("ereignis", h);
    bus.senden(bus.zustand.setze("zeigen:X", { kette: "A", von: 5, anzahl: 3, farbe: "blau", modus: "an", dauerS: 60 }));
    bus.senden(bus.zustand.setze("platz:Y", { kette: "A", von: 20, anzahl: 4, farbe: "gruen", modus: "blink" }));
    await new Promise((r) => setTimeout(r, 120));
    liveBus().off("ereignis", h);
    expect(ereignisse).toHaveLength(1);
    const d = ereignisse[0].daten as { segmente: { schluessel: string; bisMs?: number }[] };
    expect(d.segmente.map((s) => s.schluessel)).toEqual(["zeigen:X", "platz:Y"]);
    expect(d.segmente[0].bisMs).toBeGreaterThan(Date.now());
  });
});
