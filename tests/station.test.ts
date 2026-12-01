import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ledBus } from "@/lib/mqtt/client";
import { BefehlQueue } from "@/lib/station/befehlQueue";
import {
  stationBehaelter,
  stationPlatzBestaetigen,
  stationPlatzFreigeben,
  stationPlatzSuche,
  stationReferenz,
  stationTara,
  stationWiegung,
} from "@/lib/services/station";
import { artikel, behaelter, boden, leeren } from "./helfer";

const ID = "L16-B-000123";

beforeEach(async () => {
  await leeren();
  ledBus().mitschnitt = [];
  ledBus().zustand.alleLoeschen();
});

const anzeigeOk = (a: string[]) => {
  expect(a).toHaveLength(4);
  for (const z of a) {
    expect(z.length).toBeLessThanOrEqual(16);
    expect(z).toMatch(/^[\x20-\x7e]*$/);
  }
};

describe("Stations-API Logik", () => {
  it("unbekannter Behälter: Hinweis auf Tara, Tara legt an", async () => {
    const r = await stationBehaelter(ID);
    expect(r.bekannt).toBe(false);
    anzeigeOk(r.anzeige);
    await stationTara(ID, 120.5);
    expect(await prisma.behaelter.findUnique({ where: { id: ID } })).toMatchObject({ taraG: 120.5, status: "neu" });
  });

  it("ungültige ID wird abgewiesen", async () => {
    await expect(stationBehaelter("XYZ")).rejects.toMatchObject({ code: "lager_ungueltig" });
  });

  it("Referenz mit Artikel, dann Wiegung bestand bucht Zugang", async () => {
    await artikel(812, "MFA");
    await stationTara(ID, 100);
    await stationReferenz(ID, { artikelId: 812, stueckgewichtG: 12, referenzN: 10 });
    const w = await stationWiegung(ID, { bruttoG: 100 + 12 * 15 + 1, aktion: "bestand" });
    expect(w).toMatchObject({ nachzaehlen: false, menge: 15, delta: 15 });
    anzeigeOk(w.anzeige);
    const b = await prisma.buchung.findMany();
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ art: "zugang", mengeDelta: 15, behaelterId: ID, quelle: "station" });
    // danach weniger: Entnahme
    await stationWiegung(ID, { bruttoG: 100 + 12 * 12, aktion: "bestand" });
    expect((await prisma.buchung.findMany({ orderBy: { zeit: "asc" } }))[1]).toMatchObject({ art: "entnahme", mengeDelta: -3 });
  });

  it("Inventur bucht art inventur und protokolliert die Zählung", async () => {
    await artikel(812, "MFA");
    await behaelter(ID, { taraG: 100, inhalt: { create: { artikelId: 812, menge: 10, stueckgewichtG: 12 } } });
    await stationWiegung(ID, { bruttoG: 100 + 12 * 9, aktion: "inventur" });
    expect(await prisma.buchung.findFirst()).toMatchObject({ art: "inventur", mengeDelta: -1 });
    expect(await prisma.zaehlung.findFirst()).toMatchObject({ mengeVorher: 10, mengeNachher: 9 });
  });

  it("nicht eindeutiges Gewicht: nachzählen, keine Buchung", async () => {
    await artikel(812, "MFA");
    await behaelter(ID, { taraG: 100, inhalt: { create: { artikelId: 812, menge: 10, stueckgewichtG: 12 } } });
    const w = await stationWiegung(ID, { bruttoG: 100 + 12 * 9.5, aktion: "bestand" });
    expect(w).toMatchObject({ nachzaehlen: true });
    anzeigeOk(w.anzeige);
    expect(await prisma.buchung.count()).toBe(0);
  });

  it("Mischbehälter: manuell zählen", async () => {
    await artikel(1, "A");
    await artikel(2, "B");
    await behaelter(ID, { taraG: 100, inhalt: { create: [{ artikelId: 1, menge: 1, stueckgewichtG: 5 }, { artikelId: 2, menge: 1, stueckgewichtG: 7 }] } });
    await expect(stationWiegung(ID, { bruttoG: 112, aktion: "bestand" })).rejects.toMatchObject({ code: "manuell_zaehlen", status: 409 });
    const info = await stationBehaelter(ID);
    expect(info).toMatchObject({ wiegbar: false });
  });

  it("Referenz ohne Artikel bei leerem Behälter: Artikel wählen", async () => {
    await stationTara(ID, 100);
    await expect(stationReferenz(ID, { stueckgewichtG: 5, referenzN: 10 })).rejects.toMatchObject({ code: "artikel_waehlen" });
  });

  it("Platzsuche: reserviert, LED grün blinkend; bestätigen schaltet aus", async () => {
    await boden("A3", { ledStart: 96 });
    await behaelter(ID);
    const r = await stationPlatzSuche(ID);
    expect(r).toMatchObject({ art: "platz", boden: "A3", startMm: 0 });
    anzeigeOk(r.anzeige);
    expect(ledBus().mitschnitt!.at(-1)).toEqual({
      topic: "l16/lager/led/set",
      payload: { kette: "A", von: 96, anzahl: 12, farbe: "gruen", modus: "blink", dauer_s: 120 },
    });
    await stationPlatzBestaetigen(ID);
    expect(ledBus().mitschnitt!.at(-1)).toEqual({ topic: "l16/lager/led/clear", payload: { kette: "A", von: 96, anzahl: 12 } });
    expect(await prisma.behaelter.findUnique({ where: { id: ID } })).toMatchObject({ status: "eingelagert", bodenId: "A3" });
  });

  it("Platzsuche ohne Platz: Zusammenschieben gelb über den ganzen Boden", async () => {
    await boden("A1");
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A1", startMm: 0 });
    await behaelter("L16-B-000002", { status: "eingelagert", bodenId: "A1", startMm: 400 });
    await behaelter(ID);
    const r = await stationPlatzSuche(ID);
    expect(r).toMatchObject({ art: "zusammenschieben", boden: "A1" });
    expect(ledBus().mitschnitt!.at(-1)!.payload).toMatchObject({ von: 0, anzahl: 48, farbe: "gelb" });
    await stationPlatzFreigeben(ID);
    expect(ledBus().zustand.liste()).toEqual([]);
  });
});

describe("Befehls-Queue (Long-Poll)", () => {
  it("liefert sofort, wenn ein Befehl wartet", async () => {
    const q = new BefehlQueue();
    q.senden("ok");
    expect(await q.abholen(1000)).toMatchObject({ befehl: "ok" });
  });
  it("wartet auf den nächsten Befehl", async () => {
    const q = new BefehlQueue();
    const p = q.abholen(1000);
    setTimeout(() => q.senden("tara"), 20);
    expect(await p).toMatchObject({ befehl: "tara" });
  });
  it("Timeout liefert null", async () => {
    expect(await new BefehlQueue().abholen(30)).toBeNull();
  });
  it("Abbruch der Anfrage beendet das Warten", async () => {
    const q = new BefehlQueue();
    const ac = new AbortController();
    const p = q.abholen(10_000, ac.signal);
    ac.abort();
    expect(await p).toBeNull();
    q.senden("ok"); // geht an niemanden verloren, sondern in die Queue
    expect(await q.abholen(10)).toMatchObject({ befehl: "ok" });
  });
});
