import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { planePosition, sortiereSchritte, verteileAufBestellungen } from "@/lib/domain/pickplan";
import { ErpClient } from "@/lib/erp/client";
import { Drossel } from "@/lib/erp/drossel";
import { SyncDienst } from "@/lib/erp/sync";
import { ledBus } from "@/lib/mqtt/client";
import {
  pickFuerBehaelter,
  picklisteAbbrechen,
  picklisteLaden,
  picklisteStarten,
  picklisteUebernehmen,
  schrittBestaetigen,
} from "@/lib/services/picken";
import { stationBehaelter, stationWiegung } from "@/lib/services/station";
import { ErpMock } from "../sim/erpMock";
import { artikel, behaelter, boden, leeren } from "./helfer";

describe("Pick-Planung (rein)", () => {
  const v = (behaelterId: string, menge: number, ebene = 1, startMm = 0) => ({ behaelterId, menge, sektion: "A", ebene, startMm });

  it("Reste-Prinzip: kleinste Menge zuerst, auf mehrere Behälter verteilt", () => {
    const s = planePosition({ positionId: 1, artikelId: 1, mengeSoll: 5 }, [v("gross", 50), v("rest", 2), v("mittel", 10)]);
    expect(s.map((x) => [x.behaelterId, x.mengeSoll])).toEqual([["rest", 2], ["mittel", 3]]);
  });

  it("Fehlmenge, wenn der Bestand nicht reicht", () => {
    const s = planePosition({ positionId: 1, artikelId: 1, mengeSoll: 5 }, [v("a", 2), v("b", 1), v("leer", 0)]);
    expect(s.map((x) => [x.behaelterId, x.mengeSoll])).toEqual([["b", 1], ["a", 2], [null, 2]]);
  });

  it("Schritte nach Laufweg, Fehlmengen ans Ende", () => {
    const s = sortiereSchritte([
      { positionId: 1, behaelterId: null, mengeSoll: 1 },
      { positionId: 1, behaelterId: "x", mengeSoll: 1, sektion: "B", ebene: 1, startMm: 0 },
      { positionId: 2, behaelterId: "y", mengeSoll: 1, sektion: "A", ebene: 3, startMm: 500 },
      { positionId: 3, behaelterId: "z", mengeSoll: 1, sektion: "A", ebene: 3, startMm: 100 },
    ]);
    expect(s.map((x) => x.behaelterId)).toEqual(["z", "y", "x", null]);
  });

  it("Verteilung auf Bestellungen (Sammelpickliste)", () => {
    const h = [{ order_id: 5030, menge: 1 }, { order_id: 5031, menge: 2 }];
    expect(verteileAufBestellungen(2, h, new Map())).toEqual([{ orderId: 5030, menge: 1 }, { orderId: 5031, menge: 1 }]);
    expect(verteileAufBestellungen(2, h, new Map([[5030, 1], [5031, 1]]))).toEqual([{ orderId: 5031, menge: 2 }]); // 1 zu viel geht an die letzte
    // gleiche Bestellung mehrfach in herkunft (Set + einzeln)
    expect(verteileAufBestellungen(2, [{ order_id: 5021, menge: 1 }, { order_id: 5021, menge: 1 }], new Map())).toEqual([{ orderId: 5021, menge: 2 }]);
  });
});

describe("Picken mit DB", () => {
  let mock: ErpMock;

  beforeEach(async () => {
    await leeren();
    ledBus().zustand.alleLoeschen();
    ledBus().mitschnitt = [];
    mock = ErpMock.beispiel();
    await boden("A1");
    await boden("A3", { ledStart: 96 });
    await artikel(800, "BSM");
    await artikel(812, "MFA");
    await artikel(806, "SHRG");
    // MFA: Rest 1 Stück in A3, 10 Stück in A1
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A1", startMm: 0, taraG: 100, inhalt: { create: { artikelId: 812, menge: 10, stueckgewichtG: 12 } } });
    await behaelter("L16-B-000002", { status: "eingelagert", bodenId: "A3", startMm: 420, taraG: 100, inhalt: { create: { artikelId: 812, menge: 1, stueckgewichtG: 12 } } });
    await behaelter("L16-B-000003", { status: "eingelagert", bodenId: "A1", startMm: 300, taraG: 100, inhalt: { create: { artikelId: 800, menge: 5, stueckgewichtG: 50 } } });
  });

  async function liste(id: number) {
    await picklisteUebernehmen(mock.picklisten.find((p) => p.id === id)!, '"e1"');
  }

  it("plant nach Reste-Prinzip und Laufweg, LEDs: aktiv blinkt, weitere gedimmt", async () => {
    await liste(123); // 1×BSM, 2×MFA
    const l = (await picklisteStarten(123))!;
    expect(l.status).toBe("in_arbeit");
    expect(l.schritte.map((s) => [s.behaelterId, s.sku, s.mengeSoll])).toEqual([
      ["L16-B-000001", "MFA", 1],
      ["L16-B-000003", "BSM", 1],
      ["L16-B-000002", "MFA", 1],
    ]);
    expect(l.aktiverSchrittId).toBe(l.schritte[0].id);
    const sets = ledBus().zustand.liste();
    expect(sets.find((s) => s.modus === "blink")).toMatchObject({ farbe: "blau", von: 0, anzahl: 12 });
    expect(sets.filter((s) => s.modus === "an" && s.hell === 40)).toHaveLength(2);
  });

  it("Bestätigen bucht Kommission mit order_id und führt zum nächsten Schritt; Ende = fertig, LEDs aus", async () => {
    await liste(123);
    let l = (await picklisteStarten(123))!;
    for (const s of l.schritte) {
      l = (await schrittBestaetigen(s.id, s.mengeSoll, "ui"))!;
    }
    expect(l.status).toBe("fertig");
    const b = await prisma.buchung.findMany({ orderBy: { zeit: "asc" } });
    expect(b.every((x) => x.art === "kommission" && x.orderId === 5021 && x.picklisteId === 123)).toBe(true);
    expect(b.reduce((s, x) => s + x.mengeDelta, 0)).toBe(-3);
    expect((await prisma.inhalt.findFirst({ where: { behaelterId: "L16-B-000002" } }))!.menge).toBe(0);
    expect(ledBus().zustand.liste()).toEqual([]);
    expect(l.packliste[0].zeilen.every((z) => z.ist === z.soll)).toBe(true);
  });

  it("weniger entnommen: Fehlmenge", async () => {
    await liste(123);
    let l = (await picklisteStarten(123))!;
    l = (await schrittBestaetigen(l.schritte[0].id, 0, "ui"))!;
    for (const s of l.schritte.filter((x) => x.status !== "erledigt")) l = (await schrittBestaetigen(s.id, s.mengeSoll, "ui"))!;
    expect(l.status).toBe("fehlmenge");
    expect(l.positionen.find((p) => p.sku === "MFA")).toMatchObject({ mengeSoll: 2, mengeIst: 1 });
  });

  it("nicht genug Bestand: Fehlmenge-Schritt schon bei der Planung", async () => {
    await liste(124); // 3×MFA (5030:1, 5031:2), 1×SHRG (kein Bestand)
    const l = (await picklisteStarten(124))!;
    expect(l.schritte.at(-1)).toMatchObject({ sku: "SHRG", behaelterId: null, status: "fehlmenge" });
  });

  it("Sammelpickliste: Buchungen je Bestellung und Packliste", async () => {
    await liste(124);
    let l = (await picklisteStarten(124))!;
    for (const s of l.schritte.filter((x) => x.status === "offen" || x.status === "aktiv")) l = (await schrittBestaetigen(s.id, s.mengeSoll, "ui"))!;
    const b = await prisma.buchung.findMany({ where: { artikelId: 812 } });
    const jeOrder = Object.fromEntries([5030, 5031].map((o) => [o, -b.filter((x) => x.orderId === o).reduce((s, x) => s + x.mengeDelta, 0)]));
    expect(jeOrder).toEqual({ 5030: 1, 5031: 2 });
    expect(l.status).toBe("fehlmenge");
    const p5031 = l.packliste.find((p) => p.orderId === 5031)!;
    expect(p5031.zeilen).toEqual([
      { sku: "MFA", bezeichnung: "Multifunktionsablage", aus: "einzeln", soll: 2, ist: 2 },
      { sku: "SHRG", bezeichnung: "Schlauchhalter Garage", aus: "einzeln", soll: 1, ist: 0 },
    ]);
  });

  it("mit Waage: Station sieht den Pick und bucht über das Gewicht", async () => {
    await liste(123);
    const l = (await picklisteStarten(123))!;
    const info = await stationBehaelter("L16-B-000001");
    if (!("pick" in info)) throw new Error("Behälter unbekannt");
    expect(info.pick).toMatchObject({ sku: "MFA", mengeSoll: 1, mengeVorher: 10, stueckgewichtG: 12 });
    expect(info.anzeige[1]).toBe("1 entnehmen");
    const w = await stationWiegung("L16-B-000001", { bruttoG: 100 + 9 * 12, aktion: "pick" });
    expect(w).toMatchObject({ entnommen: 1, menge: 9 });
    const neu = (await picklisteLaden(123))!;
    expect(neu.schritte[0]).toMatchObject({ status: "erledigt", mengeIst: 1, quelle: "station" });
    expect(neu.aktiverSchrittId).toBe(l.schritte[1].id);
    expect(await pickFuerBehaelter("L16-B-000001")).toBeNull();
  });

  it("Abbruch: offene Schritte weg, Status offen, LEDs aus, Gebuchtes bleibt", async () => {
    await liste(123);
    const l = (await picklisteStarten(123))!;
    await schrittBestaetigen(l.schritte[0].id, 1, "ui");
    await picklisteAbbrechen(123);
    const n = (await picklisteLaden(123))!;
    expect(n.status).toBe("offen");
    expect(n.schritte.map((s) => s.status)).toEqual(["erledigt"]);
    expect(ledBus().zustand.liste()).toEqual([]);
    expect(await prisma.buchung.count()).toBe(1);
  });

  it("andere laufende Liste reserviert Bestand", async () => {
    await liste(123);
    await liste(124);
    await picklisteStarten(123); // nimmt 1 aus 000001 und 1 aus 000002 (MFA)
    const l2 = (await picklisteStarten(124))!; // braucht 3 MFA, verfügbar: 000001 noch 9
    const mfa = l2.schritte.filter((s) => s.sku === "MFA");
    expect(mfa.map((s) => [s.behaelterId, s.mengeSoll])).toEqual([["L16-B-000001", 3]]);
  });

  it("ERP-Ablauf: holen, starten melden, Ergebnis per Push mit Version", async () => {
    const client = new ErpClient({ basisUrl: "https://erp.test/lager", benutzer: "lagerhub", passwort: "geheim", fetch: mock.fetch, drossel: new Drossel(0) });
    const dienst = new SyncDienst(client, prisma);
    expect(await dienst.picklisteHolen(123)).toMatchObject({ gefunden: true, hinweis: null });
    let l = (await picklisteStarten(123))!;
    expect(await dienst.picklisteStatusMelden(123, "in_arbeit")).toMatchObject({ ok: true });
    expect(mock.picklisten[0]).toMatchObject({ status: "in_arbeit", version: 2 });
    for (const s of l.schritte) l = (await schrittBestaetigen(s.id, s.mengeSoll, "ui"))!;
    expect(await dienst.push()).toMatchObject({ ok: true });
    const a = mock.syncAufrufe[0];
    expect(a.picklisten).toEqual([{ id: 123, version: 2, status: "fertig", positionen: [{ id: 9001, menge_ist: 1 }, { id: 9004, menge_ist: 2 }] }]);
    expect(a.buchungen.every((b) => b.art === "kommission" && b.order_id === 5021)).toBe(true);
    expect(mock.picklisten[0].status).toBe("fertig");
    expect((await prisma.pickliste.findUnique({ where: { id: 123 } }))!.ergebnisGesendet).not.toBeNull();
    // erneutes Holen: 304
    const vorher = mock.aufrufe.length;
    await dienst.picklisteHolen(123);
    expect(mock.aufrufe.length).toBe(vorher + 1);
  });

  it("Storno im ERP: Statusmeldung bricht ab", async () => {
    const client = new ErpClient({ basisUrl: "https://erp.test/lager", benutzer: "lagerhub", passwort: "geheim", fetch: mock.fetch, drossel: new Drossel(0) });
    const dienst = new SyncDienst(client, prisma);
    await dienst.picklisteHolen(123);
    await picklisteStarten(123);
    mock.picklisten[0].status = "storniert";
    expect(await dienst.picklisteStatusMelden(123, "in_arbeit")).toMatchObject({ storniert: true });
    expect((await picklisteLaden(123))!.status).toBe("storniert");
    expect(ledBus().zustand.liste()).toEqual([]);
  });

  it("ERP offline beim Start: Status wird nachgeholt", async () => {
    const client = new ErpClient({ basisUrl: "https://erp.test/lager", benutzer: "lagerhub", passwort: "geheim", fetch: mock.fetch, drossel: new Drossel(0) });
    const dienst = new SyncDienst(client, prisma);
    await dienst.picklisteHolen(123);
    await picklisteStarten(123);
    mock.stoerung = { status: 0, anzahl: 1 };
    expect(await dienst.picklisteStatusMelden(123, "in_arbeit")).toMatchObject({ ok: true });
    expect((await prisma.pickliste.findUnique({ where: { id: 123 } }))!.statusAusstehend).toBe("in_arbeit");
    await dienst.push();
    expect((await prisma.pickliste.findUnique({ where: { id: 123 } }))!.statusAusstehend).toBeNull();
    expect(mock.picklisten[0].status).toBe("in_arbeit");
  });

  it("Versionskonflikt: neu holen und erneut melden", async () => {
    const client = new ErpClient({ basisUrl: "https://erp.test/lager", benutzer: "lagerhub", passwort: "geheim", fetch: mock.fetch, drossel: new Drossel(0) });
    const dienst = new SyncDienst(client, prisma);
    await dienst.picklisteHolen(123);
    await picklisteStarten(123);
    mock.picklisten[0].version = 4;
    expect(await dienst.picklisteStatusMelden(123, "in_arbeit")).toMatchObject({ ok: true });
    expect(mock.picklisten[0].version).toBe(5);
    expect((await prisma.pickliste.findUnique({ where: { id: 123 } }))!.version).toBe(5);
  });
});
