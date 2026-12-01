import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ledBus } from "@/lib/mqtt/client";
import { mengeSetzen } from "@/lib/services/lager";
import { inventurListe, regalBild, suche, zeigen } from "@/lib/services/uebersicht";
import { artikel, behaelter, boden, leeren } from "./helfer";

beforeEach(async () => {
  await leeren();
  ledBus().zustand.alleLoeschen();
  ledBus().mitschnitt = [];
  await boden("A1");
  await boden("A2", { ledStart: 48 });
  await artikel(812, "MFA", { name: "Multifunktionsablage" });
  await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A1", startMm: 420, inhalt: { create: { artikelId: 812, menge: 4 } } });
  await behaelter("L16-B-000002", { status: "eingelagert", bodenId: "A2", startMm: 0, inhalt: { create: { artikelId: 812, menge: 7 } } });
});

describe("Übersicht, Suche, Zeigen, Inventur", () => {
  it("Regalbild maßstäblich mit Behältern", async () => {
    const r = await regalBild();
    expect(r[0].sektion).toBe("A");
    expect(r[0].boeden.map((b) => b.id)).toEqual(["A2", "A1"]); // oben zuerst
    expect(r[0].boeden[1].behaelter[0]).toMatchObject({ id: "L16-B-000001", startMm: 420, breiteMm: 200 });
  });

  it("Suche nach SKU und Name liefert Orte und Summe", async () => {
    const s = await suche("Multi");
    expect(s.artikel[0]).toMatchObject({ sku: "MFA", menge: 11 });
    expect(s.artikel[0].orte.map((o) => o.platz)).toEqual(["A1 · 420 mm", "A2 · 0 mm"]);
    expect((await suche("000002")).behaelter).toHaveLength(1);
  });

  it("zeigen?sku: LED blau an allen Behältern für 60 s", async () => {
    const z = await zeigen({ sku: "MFA" });
    expect(z.orte).toHaveLength(2);
    const sets = ledBus().mitschnitt!.filter((n) => n.topic.endsWith("/set"));
    expect(sets.map((n) => n.payload)).toEqual([
      { kette: "A", von: 25, anzahl: 12, farbe: "blau", modus: "an", dauer_s: 60 },
      { kette: "A", von: 48, anzahl: 12, farbe: "blau", modus: "an", dauer_s: 60 },
    ]);
  });

  it("zeigen mit unbekannter SKU", async () => {
    await expect(zeigen({ sku: "GIBTSNICHT" })).rejects.toMatchObject({ code: "lager_nicht_gefunden" });
  });

  it("Inventurliste zeigt letzte Zählung und Abweichung", async () => {
    await mengeSetzen({ behaelterId: "L16-B-000001", artikelId: 812, menge: 3, art: "inventur", quelle: "ui" });
    const l = await inventurListe();
    const z = l.find((b) => b.id === "L16-B-000001")!.inhalt[0];
    expect(z).toMatchObject({ menge: 3, abweichung: -1 });
    expect(await prisma.buchung.findFirst()).toMatchObject({ art: "inventur", mengeDelta: -1, quelle: "ui" });
  });

  it("korrektur bucht art korrektur", async () => {
    await mengeSetzen({ behaelterId: "L16-B-000002", artikelId: 812, menge: 9, art: "korrektur", quelle: "ui" });
    expect(await prisma.buchung.findFirst()).toMatchObject({ art: "korrektur", mengeDelta: 2 });
  });
});
