/**
 * Nachbau der ERP-Lager-API v1.0 im Speicher (docs/lager-api.md).
 * Wird von den Tests (als fetch-Ersatz) und vom Simulator (als HTTP-Server) benutzt.
 */
import { createHash } from "node:crypto";
import type { ErpArtikel, ErpPickliste, SyncAnfrage } from "../src/lib/erp/types";

export interface MockAntwort {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export class ErpMock {
  artikel: ErpArtikel[] = [];
  picklisten: ErpPickliste[] = [];
  gebucht = new Map<string, SyncAnfrage["buchungen"][number]>();
  orte = new Map<number, SyncAnfrage["orte"][number]>();
  etiketten: { job_id: number; anzahl: number }[] = [];
  syncAufrufe: SyncAnfrage[] = [];
  aufrufe: { methode: string; pfad: string; zeit: number }[] = [];
  /** Fehler erzwingen: nächste n Aufrufe liefern diesen Status (0 = Netzwerkfehler). */
  stoerung: { status: number; anzahl: number; retryAfter?: number } | null = null;
  /** Artikel-IDs, deren Buchungen abgelehnt werden. */
  unbekannteArtikel = new Set<number>();
  api = "1.0";
  private jobNr = 0;

  constructor(public auth = { benutzer: "lagerhub", passwort: "geheim" }) {}

  static beispiel(): ErpMock {
    const m = new ErpMock();
    const t = "2026-11-28T09:12:00Z";
    const a = (id: number, sku: string, name: string, typ: ErpArtikel["typ"] = "fertig"): ErpArtikel => ({
      id, sku, name, typ, lagergefuehrt: typ !== "set", aktiv: true, woo_produkt_id: id - 300, woo_bestand: 10, erp_bestand: 10, set_komponenten: null, geaendert: t,
    });
    m.artikel = [
      a(800, "BSM", "Basismodul"),
      a(805, "HMHR", "Halter Mähroboter"),
      a(806, "SHRG", "Schlauchhalter Garage"),
      a(812, "MFA", "Multifunktionsablage"),
      a(830, "SCHR-M4", "Schraube M4x12", "halbzeug"),
      a(840, "PLA-SW", "PLA schwarz 1 kg", "filament"),
      { ...a(901, "SET-GARAGE", "Set GARAGE", "set"), set_komponenten: [
        { artikel_id: 800, sku: "BSM", menge: 1 },
        { artikel_id: 805, sku: "HMHR", menge: 1 },
        { artikel_id: 806, sku: "SHRG", menge: 1 },
        { artikel_id: 812, sku: "MFA", menge: 1 },
      ] },
    ];
    m.picklisten = [
      {
        id: 123, typ: "auftrag", status: "offen", version: 1,
        bestellungen: [{ order_id: 5021, nummer: "5021", kunde: "M. Beispiel" }],
        erstellt: "2026-12-01T12:58:10Z", geaendert: "2026-12-01T12:58:10Z",
        positionen: [
          { id: 9001, artikel_id: 800, sku: "BSM", bezeichnung: "Basismodul", menge_soll: 1, menge_ist: null, herkunft: [{ order_id: 5021, menge: 1, aus: "Set GARAGE" }] },
          { id: 9004, artikel_id: 812, sku: "MFA", bezeichnung: "Multifunktionsablage", menge_soll: 2, menge_ist: null, herkunft: [
            { order_id: 5021, menge: 1, aus: "Set GARAGE" },
            { order_id: 5021, menge: 1, aus: "einzeln" },
          ] },
        ],
      },
      {
        id: 124, typ: "sammel", status: "offen", version: 1,
        bestellungen: [
          { order_id: 5030, nummer: "5030", kunde: "A. Kunde" },
          { order_id: 5031, nummer: "5031", kunde: "B. Kundin" },
        ],
        erstellt: "2026-12-01T13:30:00Z", geaendert: "2026-12-01T13:30:00Z",
        positionen: [
          { id: 9101, artikel_id: 812, sku: "MFA", bezeichnung: "Multifunktionsablage", menge_soll: 3, menge_ist: null, herkunft: [
            { order_id: 5030, menge: 1, aus: "einzeln" },
            { order_id: 5031, menge: 2, aus: "einzeln" },
          ] },
          { id: 9102, artikel_id: 806, sku: "SHRG", bezeichnung: "Schlauchhalter Garage", menge_soll: 1, menge_ist: null, herkunft: [{ order_id: 5031, menge: 1, aus: "einzeln" }] },
        ],
      },
    ];
    return m;
  }

  private etag(x: unknown) {
    return `"${createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 16)}"`;
  }

  private fehler(status: number, code: string, message: string, data: Record<string, unknown> = {}): MockAntwort {
    return { status, headers: {}, body: { code, message, data: { status, ...data } } };
  }

  private jetzt() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  handle(methode: string, url: string, headers: Record<string, string>, body: unknown): MockAntwort | "netzwerk" {
    const u = new URL(url, "http://erp");
    const pfad = u.pathname.replace(/^.*\/lager/, "");
    this.aufrufe.push({ methode, pfad: pfad + u.search, zeit: Date.now() });

    if (this.stoerung && this.stoerung.anzahl > 0) {
      this.stoerung.anzahl--;
      const s = this.stoerung;
      if (this.stoerung.anzahl === 0) this.stoerung = null;
      if (s.status === 0) return "netzwerk";
      const a = this.fehler(s.status, s.status === 429 ? "lager_zu_schnell" : "lager_intern", "Störung");
      if (s.retryAfter) a.headers["retry-after"] = String(s.retryAfter);
      return a;
    }

    const erwartet = `Basic ${Buffer.from(`${this.auth.benutzer}:${this.auth.passwort}`).toString("base64")}`;
    if (headers.authorization !== erwartet) return this.fehler(401, "rest_forbidden", "Anmeldung fehlt");
    const inm = headers["if-none-match"];

    if (methode === "GET" && pfad === "/status") {
      return { status: 200, headers: {}, body: { api: this.api, zeit: this.jetzt(), picklisten_offen: this.picklisten.filter((p) => p.status === "offen").length, letzter_sync: null } };
    }

    if (methode === "GET" && pfad === "/artikel") {
      const seit = u.searchParams.get("seit");
      const nach = Number(u.searchParams.get("nach") ?? 0);
      const limit = Math.min(500, Number(u.searchParams.get("limit") ?? 500));
      const liste = this.artikel.filter((a) => (!seit || a.geaendert > seit) && a.id > nach).sort((a, b) => a.id - b.id);
      // wie im ERP: ETag aus MAX(geaendert) + Anzahl, unabhängig von der Abfrage
      const tag = this.etag([this.artikel.reduce((m, a) => (a.geaendert > m ? a.geaendert : m), ""), this.artikel.length, nach]);
      if (inm && inm === tag) return { status: 304, headers: { etag: tag }, body: null };
      const seite = liste.slice(0, limit);
      return {
        status: 200,
        headers: { etag: tag },
        body: { artikel: seite, naechste_seite: liste.length > limit ? seite[seite.length - 1].id : null, stand: this.jetzt() },
      };
    }

    if (methode === "GET" && pfad === "/picklisten") {
      const st = (u.searchParams.get("status") ?? "offen,in_arbeit").split(",");
      const liste = this.picklisten.filter((p) => st.includes(p.status));
      const tag = this.etag(liste.map((p) => [p.id, p.version, p.status]));
      if (inm && inm === tag) return { status: 304, headers: { etag: tag }, body: null };
      return { status: 200, headers: { etag: tag }, body: { picklisten: liste, stand: this.jetzt() } };
    }

    const mListe = pfad.match(/^\/picklisten\/(\d+)$/);
    if (methode === "GET" && mListe) {
      const p = this.picklisten.find((x) => x.id === Number(mListe[1]));
      if (!p) return this.fehler(404, "lager_nicht_gefunden", "Pickliste unbekannt");
      const tag = this.etag([p.id, p.version, p.status]);
      if (inm && inm === tag) return { status: 304, headers: { etag: tag }, body: null };
      return { status: 200, headers: { etag: tag }, body: p };
    }

    const mStatus = pfad.match(/^\/picklisten\/(\d+)\/status$/);
    if (methode === "POST" && mStatus) {
      const p = this.picklisten.find((x) => x.id === Number(mStatus[1]));
      if (!p) return this.fehler(404, "lager_nicht_gefunden", "Pickliste unbekannt");
      const b = body as { status: string; version: number };
      if (p.status === "storniert") return this.fehler(409, "lager_version_konflikt", "Pickliste storniert", { status: "storniert" });
      if (b.version !== p.version) return this.fehler(409, "lager_version_konflikt", `Pickliste ${p.id} hat Version ${p.version}, gesendet wurde ${b.version}.`);
      if (!["in_arbeit", "offen"].includes(b.status)) return this.fehler(400, "lager_ungueltig", "status", { felder: ["status"] });
      p.status = b.status as ErpPickliste["status"];
      p.version++;
      return { status: 200, headers: {}, body: p };
    }

    if (methode === "POST" && pfad === "/sync") {
      const b = body as SyncAnfrage;
      if (b.buchungen.length > 200 || b.orte.length > 500 || b.picklisten.length > 20) return this.fehler(413, "lager_zu_gross", "zu viele Einträge");
      this.syncAufrufe.push(b);
      const ok: string[] = [];
      const doppelt: string[] = [];
      const fehler: { uuid: string; code: string; message: string }[] = [];
      for (const x of b.buchungen) {
        if (this.gebucht.has(x.uuid)) doppelt.push(x.uuid);
        else if (this.unbekannteArtikel.has(x.artikel_id) || !this.artikel.some((a) => a.id === x.artikel_id)) {
          fehler.push({ uuid: x.uuid, code: "lager_nicht_gefunden", message: `Artikel ${x.artikel_id} unbekannt` });
        } else if (x.art === "kommission" && !x.order_id) {
          fehler.push({ uuid: x.uuid, code: "lager_ungueltig", message: "order_id fehlt" });
        } else {
          this.gebucht.set(x.uuid, x);
          ok.push(x.uuid);
        }
      }
      for (const o of b.orte) this.orte.set(o.artikel_id, o);
      const pl = [];
      for (const r of b.picklisten) {
        const p = this.picklisten.find((x) => x.id === r.id);
        if (!p) continue;
        p.status = r.status;
        p.version++;
        for (const pos of r.positionen) {
          const x = p.positionen.find((y) => y.id === pos.id);
          if (x) x.menge_ist = pos.menge_ist;
        }
        pl.push({ id: p.id, status: p.status, version: p.version });
      }
      return { status: 200, headers: {}, body: { ok, doppelt, fehler, picklisten: pl, stand: this.jetzt() } };
    }

    if (methode === "POST" && pfad === "/etiketten") {
      const b = body as { etiketten: unknown[] };
      if (!Array.isArray(b.etiketten) || b.etiketten.length === 0) return this.fehler(400, "lager_ungueltig", "etiketten", { felder: ["etiketten"] });
      if (b.etiketten.length > 50) return this.fehler(413, "lager_zu_gross", "max. 50 Etiketten");
      const job = { job_id: ++this.jobNr, anzahl: b.etiketten.length };
      this.etiketten.push(job);
      return { status: 201, headers: {}, body: { job_id: job.job_id, seiten: b.etiketten.length, status: "pending" } };
    }

    return this.fehler(404, "rest_no_route", `Keine Route ${methode} ${pfad}`);
  }

  /** fetch-Ersatz für Tests. */
  fetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const a = this.handle(init?.method ?? "GET", url, headers, body);
    if (a === "netzwerk") throw new TypeError("fetch failed");
    return new Response(a.status === 304 || a.body == null ? null : JSON.stringify(a.body), {
      status: a.status,
      headers: { "content-type": "application/json", ...a.headers },
    });
  };
}
