import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ErpClient } from "@/lib/erp/client";
import { Drossel } from "@/lib/erp/drossel";
import { backoffMs, SyncDienst } from "@/lib/erp/sync";
import { buchen } from "@/lib/services/lager";
import { ErpMock } from "../sim/erpMock";
import { artikel, behaelter, boden, leeren } from "./helfer";

let mock: ErpMock;
let jetzt: Date;
let dienst: SyncDienst;

function neu(abstandMs = 0) {
  const client = new ErpClient({ basisUrl: "https://erp.test/wp-json/lw16/v1/lager", benutzer: "lagerhub", passwort: "geheim", fetch: mock.fetch, drossel: new Drossel(abstandMs) });
  dienst = new SyncDienst(client, prisma, () => jetzt);
  return dienst;
}

beforeEach(async () => {
  await leeren();
  mock = ErpMock.beispiel();
  jetzt = new Date("2026-12-01T13:00:00Z");
  neu();
});

describe("Artikel-Pull", () => {
  it("holt alle Artikel, merkt stand und ETag, danach 304", async () => {
    expect(await dienst.artikelHolen()).toMatchObject({ ok: true, info: "7 Artikel aktualisiert" });
    expect(await prisma.artikel.count()).toBe(7);
    const s = await dienst.status();
    expect(s.seitArtikel).toBeTruthy();
    expect(s.etagArtikel).toBeTruthy();
    expect(await dienst.artikelHolen()).toMatchObject({ ok: true, info: "Artikel unverändert (304)" });
    expect(mock.aufrufe.at(-1)!.pfad).toContain("seit=");
  });

  it("lokale Zone bleibt beim Update erhalten", async () => {
    await dienst.artikelHolen();
    await prisma.artikel.update({ where: { id: 812 }, data: { zone: "Druck" } });
    mock.artikel.find((a) => a.id === 812)!.name = "MFA neu";
    mock.artikel.find((a) => a.id === 812)!.geaendert = "2099-01-01T00:00:00Z";
    await dienst.artikelHolen();
    expect(await prisma.artikel.findUnique({ where: { id: 812 } })).toMatchObject({ name: "MFA neu", zone: "Druck" });
  });
});

describe("Push", () => {
  async function vorbereiten() {
    await artikel(812, "MFA");
    await boden("A3");
    await behaelter("L16-B-000123", { status: "eingelagert", bodenId: "A3", startMm: 420, inhalt: { create: { artikelId: 812, menge: 4 } } });
    await buchen(prisma, { artikelId: 812, mengeDelta: 4, art: "zugang", behaelterId: "L16-B-000123", quelle: "station" }, jetzt);
  }

  it("sendet Buchungen und Orte in einem Request und markiert sie", async () => {
    await vorbereiten();
    expect(await dienst.push()).toMatchObject({ ok: true });
    expect(mock.syncAufrufe).toHaveLength(1);
    const a = mock.syncAufrufe[0];
    expect(a.buchungen[0]).toMatchObject({ artikel_id: 812, menge_delta: 4, art: "zugang", behaelter_id: "L16-B-000123" });
    expect(a.orte).toEqual([{ artikel_id: 812, menge_physisch: 4, orte: [{ behaelter_id: "L16-B-000123", boden: "A3", start_mm: 420, menge: 4 }] }]);
    expect(await prisma.buchung.count({ where: { gesendetAm: null } })).toBe(0);
    expect(await prisma.ortGeaendert.count()).toBe(0);
    // nichts mehr zu tun: kein weiterer Request
    await dienst.push();
    expect(mock.syncAufrufe).toHaveLength(1);
  });

  it("Idempotenz: Antwort verloren, Wiederholung landet in doppelt, nichts doppelt gebucht", async () => {
    await vorbereiten();
    // ERP bucht, aber die Antwort geht verloren
    const original = mock.fetch;
    let erstes = true;
    const client = new ErpClient({
      basisUrl: "https://erp.test/lager", benutzer: "lagerhub", passwort: "geheim", drossel: new Drossel(0),
      fetch: async (u, i) => {
        const r = await original(u, i);
        if (erstes && String(u).endsWith("/sync")) {
          erstes = false;
          throw new TypeError("Verbindung abgerissen");
        }
        return r;
      },
    });
    dienst = new SyncDienst(client, prisma, () => jetzt);
    expect(await dienst.push()).toMatchObject({ ok: false });
    expect(mock.gebucht.size).toBe(1);
    expect(await prisma.buchung.count({ where: { gesendetAm: null } })).toBe(1); // Warteschlange erhalten
    jetzt = new Date(jetzt.getTime() + 61_000);
    expect(await dienst.push()).toMatchObject({ ok: true });
    expect(mock.syncAufrufe.at(-1)!.buchungen).toHaveLength(1);
    expect(mock.gebucht.size).toBe(1);
    expect(await prisma.buchung.count({ where: { gesendetAm: null } })).toBe(0);
  });

  it("Teilfehler: abgelehnte Buchung wird markiert und nicht erneut gesendet", async () => {
    await vorbereiten();
    await artikel(999, "WEG");
    await buchen(prisma, { artikelId: 999, mengeDelta: 1, art: "korrektur", quelle: "ui" }, jetzt);
    const r = await dienst.push();
    expect(r).toMatchObject({ ok: true, info: "1 Buchungen gesendet, 1 abgelehnt" });
    const f = await prisma.buchung.findFirst({ where: { artikelId: 999 } });
    expect(f).toMatchObject({ fehlerCode: "lager_nicht_gefunden", gesendetAm: null });
    await buchen(prisma, { artikelId: 812, mengeDelta: 1, art: "korrektur", quelle: "ui" }, jetzt);
    await dienst.push();
    expect(mock.syncAufrufe.at(-1)!.buchungen.map((b) => b.artikel_id)).toEqual([812]);
    // nach Korrektur wieder freigeben
    mock.artikel.push({ ...mock.artikel[0], id: 999, sku: "WEG" });
    await dienst.buchungFreigeben(f!.uuid);
    await dienst.push();
    expect(await prisma.buchung.count({ where: { gesendetAm: null } })).toBe(0);
  });

  it("mehr als 200 Buchungen: mehrere Requests mit je max. 200", async () => {
    await artikel(812, "MFA");
    for (let i = 0; i < 450; i++) await buchen(prisma, { artikelId: 812, mengeDelta: 1, art: "zugang", quelle: "ui" }, new Date(jetzt.getTime() + i));
    await dienst.push();
    expect(mock.syncAufrufe.map((a) => a.buchungen.length)).toEqual([200, 200, 50]);
    expect(await prisma.buchung.count({ where: { gesendetAm: null } })).toBe(0);
  });
});

describe("Backoff", () => {
  it("1, 2, 5, 15, 15 min", () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => backoffMs(n) / 60_000)).toEqual([1, 2, 5, 15, 15, 15]);
  });

  it("Fehler setzen naechsterVersuch, Erfolg setzt zurück; bereit() respektiert Backoff", async () => {
    await artikel(812, "MFA");
    await buchen(prisma, { artikelId: 812, mengeDelta: 1, art: "zugang", quelle: "ui" }, jetzt);
    mock.stoerung = { status: 500, anzahl: 3 };
    const erwartet = [1, 2, 5];
    for (const min of erwartet) {
      expect(await dienst.push()).toMatchObject({ ok: false });
      const s = await dienst.status();
      expect((s.naechsterVersuch!.getTime() - jetzt.getTime()) / 60_000).toBe(min);
      expect(await dienst.bereit()).toMatchObject({ ja: false, grund: "Backoff" });
      jetzt = s.naechsterVersuch!;
    }
    expect(await dienst.bereit()).toMatchObject({ ja: true });
    expect(await dienst.push()).toMatchObject({ ok: true });
    expect(await dienst.status()).toMatchObject({ fehlerZahl: 0, naechsterVersuch: null });
  });

  it("429 mit Retry-After verlängert den Backoff", async () => {
    mock.stoerung = { status: 429, anzahl: 1, retryAfter: 600 };
    await dienst.artikelHolen();
    const s = await dienst.status();
    expect((s.naechsterVersuch!.getTime() - jetzt.getTime()) / 1000).toBe(600);
  });

  it("Netzwerkfehler blockiert nichts Lokales", async () => {
    mock.stoerung = { status: 0, anzahl: 5 };
    expect(await dienst.artikelHolen()).toMatchObject({ ok: false });
    // lokale Buchung geht weiter
    await artikel(812, "MFA");
    await buchen(prisma, { artikelId: 812, mengeDelta: 1, art: "zugang", quelle: "ui" });
    expect(await prisma.buchung.count()).toBe(1);
  });
});

describe("API-Version", () => {
  it("andere Hauptversion stoppt den Sync", async () => {
    mock.api = "2.0";
    expect(await dienst.statusPruefen()).toMatchObject({ ok: false });
    expect(await dienst.bereit()).toMatchObject({ ja: false });
    mock.api = "1.3";
    expect(await dienst.statusPruefen()).toMatchObject({ ok: true });
  });
});

describe("Drossel (max. 1 Request pro 10 s)", () => {
  it("hält 10 s Abstand und lässt interaktive Requests vor", async () => {
    let t = 0;
    const gestartet: string[] = [];
    const zeiten: number[] = [];
    const d = new Drossel(10_000, () => t, async (ms) => {
      t += ms;
    });
    const auftrag = (n: string) => async () => {
      gestartet.push(n);
      zeiten.push(t);
      return n;
    };
    const p = [d.ausfuehren(auftrag("push1")), d.ausfuehren(auftrag("push2")), d.ausfuehren(auftrag("pick"), "hoch")];
    await Promise.all(p);
    expect(gestartet).toEqual(["push1", "pick", "push2"]);
    expect(zeiten).toEqual([0, 10_000, 20_000]);
  });

  it("echter Client: zwei Requests kurz hintereinander warten aufeinander", async () => {
    neu(150);
    const t0 = Date.now();
    await Promise.all([dienst.client.status(), dienst.client.status()]);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(140);
  });
});

describe("Drossel-Abstand aus der Umgebung", () => {
  it("echtes ERP immer 10 s, nur localhost darf kürzer", async () => {
    const { drosselAbstand } = await import("@/lib/erp/sync");
    expect(drosselAbstand("https://lindenweg16.de/wp-json/lw16/v1/lager", "500")).toBe(10_000);
    expect(drosselAbstand("http://localhost:4010/wp-json/lw16/v1/lager", "500")).toBe(500);
    expect(drosselAbstand("http://localhost:4010/x")).toBe(10_000);
  });
});
