import type { PrismaClient, SyncStatus } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { einmal } from "../einmal";
import { orteVonArtikel } from "../services/lager";
import { picklisteAbbrechen, picklisteLaden, picklisteUebernehmen } from "../services/picken";
import { signale } from "../signale";
import { ErpClient, ErpFehler } from "./client";
import { Drossel } from "./drossel";
import { API_HAUPTVERSION, type SyncAnfrage, type SyncOrt, type SyncPickliste } from "./types";

/** Backoff nach Fehlern: 1, 2, 5, 15 min, danach bleibt es bei 15 min. */
export const BACKOFF_MIN = [1, 2, 5, 15];
export const MAX_BUCHUNGEN = 200;
export const MAX_ORTE = 500;
export const MAX_PICKLISTEN = 20;

export const TAKT = {
  artikelMs: 15 * 60_000,
  picklistenMs: 15 * 60_000,
  pushMs: 5 * 60_000,
};

export function backoffMs(fehlerZahl: number): number {
  const i = Math.min(Math.max(fehlerZahl, 1), BACKOFF_MIN.length) - 1;
  return BACKOFF_MIN[i] * 60_000;
}

export type Ergebnis = { ok: true; info: string } | { ok: false; fehler: string };

/**
 * Abgleich mit dem ERP. Alles läuft über die Drossel des Clients.
 * Fehler setzen den Backoff; die Warteschlange (ungesendete Buchungen) bleibt in der DB.
 */
export class SyncDienst {
  constructor(
    public client: ErpClient,
    private db: PrismaClient = defaultPrisma,
    private jetzt: () => Date = () => new Date(),
  ) {}

  async status(): Promise<SyncStatus> {
    return this.db.syncStatus.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  }

  /** Kann der Hintergrund gerade senden? (kein Backoff, API-Version passt) */
  async bereit(): Promise<{ ja: boolean; grund?: string }> {
    const s = await this.status();
    if (!this.client.konfiguriert) return { ja: false, grund: "ERP nicht konfiguriert" };
    if (s.apiGesperrt) return { ja: false, grund: `API-Version ${s.apiVersion} passt nicht` };
    if (s.naechsterVersuch && s.naechsterVersuch > this.jetzt()) return { ja: false, grund: "Backoff" };
    return { ja: true };
  }

  private async erfolg() {
    await this.db.syncStatus.update({ where: { id: 1 }, data: { fehlerZahl: 0, naechsterVersuch: null, letzterErfolg: this.jetzt() } });
  }

  private async fehler(e: unknown, wo: string): Promise<Ergebnis> {
    const s = await this.status();
    const text = `${wo}: ${e instanceof Error ? e.message : String(e)}`;
    const zahl = s.fehlerZahl + 1;
    let warte = backoffMs(zahl);
    if (e instanceof ErpFehler && e.retryAfterS) warte = Math.max(warte, e.retryAfterS * 1000);
    await this.db.syncStatus.update({
      where: { id: 1 },
      data: { fehlerZahl: zahl, letzterFehler: text, letzterFehlerAm: this.jetzt(), naechsterVersuch: new Date(this.jetzt().getTime() + warte) },
    });
    return { ok: false, fehler: text };
  }

  /** GET /status, prüft die Hauptversion. */
  async statusPruefen(): Promise<Ergebnis> {
    await this.status();
    try {
      const r = await this.client.status();
      const api = r.daten!.api;
      const passt = api.split(".")[0] === API_HAUPTVERSION;
      await this.db.syncStatus.update({ where: { id: 1 }, data: { apiVersion: api, apiGesperrt: !passt } });
      await this.erfolg();
      return passt ? { ok: true, info: `API ${api}, ${r.daten!.picklisten_offen} Picklisten offen` } : { ok: false, fehler: `API ${api} passt nicht zu Hub (v${API_HAUPTVERSION}). Sync gestoppt.` };
    } catch (e) {
      return this.fehler(e, "Status");
    }
  }

  /** Artikel seit dem letzten Stand holen (ETag, Seiten über `nach`). */
  async artikelHolen(): Promise<Ergebnis> {
    const s = await this.status();
    try {
      let r = await this.client.artikel({ seit: s.seitArtikel, etag: s.etagArtikel });
      if (r.status === 304) {
        await this.db.syncStatus.update({ where: { id: 1 }, data: { letzterPull: this.jetzt() } });
        await this.erfolg();
        return { ok: true, info: "Artikel unverändert (304)" };
      }
      const etag = r.etag;
      let n = 0;
      let stand = r.daten!.stand;
      for (;;) {
        for (const a of r.daten!.artikel) {
          const daten = {
            sku: a.sku,
            name: a.name,
            typ: a.typ,
            lagergefuehrt: a.lagergefuehrt,
            aktiv: a.aktiv,
            setKomponenten: a.set_komponenten ? JSON.stringify(a.set_komponenten) : null,
            aktualisiert: new Date(a.geaendert),
          };
          // SKU kann zwischen Artikeln wandern: alte Belegung freigeben
          await this.db.artikel.deleteMany({ where: { sku: a.sku, id: { not: a.id }, inhalt: { none: {} } } });
          await this.db.artikel.upsert({ where: { id: a.id }, create: { id: a.id, ...daten }, update: daten });
          n++;
        }
        if (!r.daten!.naechste_seite) break;
        r = await this.client.artikel({ seit: s.seitArtikel, nach: r.daten!.naechste_seite });
        stand = r.daten!.stand ?? stand;
      }
      await this.db.syncStatus.update({ where: { id: 1 }, data: { etagArtikel: etag, seitArtikel: stand, letzterPull: this.jetzt() } });
      await this.erfolg();
      return { ok: true, info: `${n} Artikel aktualisiert` };
    } catch (e) {
      return this.fehler(e, "Artikel");
    }
  }

  /** Fallback: offene Picklisten (meist 304). */
  async picklistenHolen(): Promise<Ergebnis> {
    const s = await this.status();
    try {
      const r = await this.client.picklisten("offen", s.etagPicklisten);
      if (r.status === 304) {
        await this.erfolg();
        return { ok: true, info: "Picklisten unverändert (304)" };
      }
      for (const p of r.daten!.picklisten) await picklisteUebernehmen(p, null, this.db);
      await this.db.syncStatus.update({ where: { id: 1 }, data: { etagPicklisten: r.etag } });
      await this.erfolg();
      return { ok: true, info: `${r.daten!.picklisten.length} offene Picklisten` };
    } catch (e) {
      return this.fehler(e, "Picklisten");
    }
  }

  /**
   * Eine Pickliste holen (beim Öffnen von /picken/{id}). Ohne ERP bleibt der Cache.
   * Liefert die lokale Liste und ggf. einen Hinweis.
   */
  async picklisteHolen(id: number): Promise<{ hinweis: string | null; gefunden: boolean }> {
    const lokal = await this.db.pickliste.findUnique({ where: { id } });
    try {
      const r = await this.client.pickliste(id, lokal?.etag);
      if (r.status !== 304) await picklisteUebernehmen(r.daten!, r.etag, this.db);
      return { hinweis: null, gefunden: true };
    } catch (e) {
      if (e instanceof ErpFehler && e.status === 404) return { hinweis: `Pickliste ${id} gibt es im ERP nicht`, gefunden: !!lokal };
      return { hinweis: `ERP nicht erreichbar (${(e as Error).message}). ${lokal ? "Zwischengespeicherte Liste." : ""}`, gefunden: !!lokal };
    }
  }

  /**
   * Start/Abbruch ans ERP melden. Bei Netzfehler wird die Meldung vorgemerkt (statusAusstehend)
   * und später nachgeholt; das Picken läuft trotzdem.
   */
  async picklisteStatusMelden(id: number, status: "in_arbeit" | "offen"): Promise<{ ok: boolean; storniert?: boolean; hinweis?: string }> {
    const liste = await this.db.pickliste.findUnique({ where: { id } });
    if (!liste) return { ok: false, hinweis: "Pickliste unbekannt" };
    const senden = async (version: number) => this.client.picklisteStatus(id, status, version);
    try {
      let r;
      try {
        r = await senden(liste.version);
      } catch (e) {
        if (!(e instanceof ErpFehler) || e.status !== 409) throw e;
        if (e.data?.status === "storniert") {
          await picklisteAbbrechen(id, this.db, "storniert");
          return { ok: false, storniert: true, hinweis: "Pickliste wurde im ERP storniert" };
        }
        // Version veraltet: neu holen und einmal wiederholen
        const neu = await this.client.pickliste(id);
        await picklisteUebernehmen(neu.daten!, neu.etag, this.db);
        r = await senden(neu.daten!.version);
      }
      await this.db.pickliste.update({ where: { id }, data: { version: r.daten!.version, statusAusstehend: null } });
      return { ok: true };
    } catch (e) {
      if (e instanceof ErpFehler && e.data?.status === "storniert") {
        await picklisteAbbrechen(id, this.db, "storniert");
        return { ok: false, storniert: true, hinweis: "Pickliste wurde im ERP storniert" };
      }
      await this.db.pickliste.update({ where: { id }, data: { statusAusstehend: status } });
      return { ok: true, hinweis: `ERP nicht erreichbar, Status „${status}“ wird nachgeholt` };
    }
  }

  /** Was liegt in der Warteschlange? */
  async warteschlange() {
    const [buchungen, fehlerhaft, orte, picklisten, statusOffen] = await Promise.all([
      this.db.buchung.count({ where: { gesendetAm: null, fehlerCode: null } }),
      this.db.buchung.count({ where: { gesendetAm: null, fehlerCode: { not: null } } }),
      this.db.ortGeaendert.count(),
      this.db.pickliste.count({ where: { status: { in: ["fertig", "fehlmenge"] }, ergebnisGesendet: null } }),
      this.db.pickliste.count({ where: { statusAusstehend: { not: null } } }),
    ]);
    return { buchungen, fehlerhaft, orte, picklisten, statusOffen, leer: buchungen + orte + picklisten + statusOffen === 0 };
  }

  private async buendelBauen(): Promise<{ anfrage: SyncAnfrage; ortStand: Map<number, Date> } | null> {
    const buchungen = await this.db.buchung.findMany({ where: { gesendetAm: null, fehlerCode: null }, orderBy: { zeit: "asc" }, take: MAX_BUCHUNGEN });
    const geaendert = await this.db.ortGeaendert.findMany({ orderBy: { seit: "asc" }, take: MAX_ORTE });
    const listen = await this.db.pickliste.findMany({
      where: { status: { in: ["fertig", "fehlmenge"] }, ergebnisGesendet: null },
      take: MAX_PICKLISTEN,
      orderBy: { abgeschlossenAm: "asc" },
    });
    if (buchungen.length + geaendert.length + listen.length === 0) return null;

    const orte: SyncOrt[] = [];
    for (const g of geaendert) {
      const o = await orteVonArtikel(g.artikelId, this.db);
      const alle = await this.db.inhalt.aggregate({ where: { artikelId: g.artikelId, behaelter: { status: { not: "entnommen" } } }, _sum: { menge: true } });
      orte.push({
        artikel_id: g.artikelId,
        menge_physisch: alle._sum.menge ?? 0,
        orte: o.map((x) => ({ behaelter_id: x.behaelterId, boden: x.boden.id, start_mm: x.startMm, menge: x.menge })),
      });
    }

    const picklisten: SyncPickliste[] = [];
    for (const l of listen) {
      const v = await picklisteLaden(l.id, this.db);
      if (!v) continue;
      picklisten.push({
        id: l.id,
        version: l.version,
        status: l.status as "fertig" | "fehlmenge",
        positionen: v.positionen.map((p) => ({ id: p.id, menge_ist: p.mengeIst })),
      });
    }

    return {
      anfrage: {
        hub_zeit: this.jetzt().toISOString().replace(/\.\d{3}Z$/, "Z"),
        buchungen: buchungen.map((b) => ({
          uuid: b.uuid,
          zeit: b.zeit.toISOString().replace(/\.\d{3}Z$/, "Z"),
          artikel_id: b.artikelId,
          menge_delta: b.mengeDelta,
          art: b.art,
          behaelter_id: b.behaelterId,
          pickliste_id: b.picklisteId,
          order_id: b.orderId,
          quelle: b.quelle,
        })),
        orte,
        picklisten,
      },
      ortStand: new Map(geaendert.map((g) => [g.artikelId, g.seit])),
    };
  }

  /**
   * Push: ein POST /sync pro Bündel (max. 200 Buchungen). Mehr Bündel laufen nacheinander durch die Drossel.
   * Idempotent: ok und doppelt gelten als gesendet. Teilfehler werden markiert und nicht erneut gesendet.
   */
  async push(maxBuendel = 10): Promise<Ergebnis> {
    await this.status();
    let gesendet = 0;
    let fehlerhaft = 0;
    try {
      // Ausstehende Statusmeldungen zuerst
      for (const l of await this.db.pickliste.findMany({ where: { statusAusstehend: { not: null } } })) {
        const r = await this.picklisteStatusMelden(l.id, l.statusAusstehend as "in_arbeit" | "offen");
        if (r.hinweis && !r.storniert && r.ok) throw new ErpFehler(r.hinweis, 0, "netzwerk");
      }
      for (let i = 0; i < maxBuendel; i++) {
        const b = await this.buendelBauen();
        if (!b) break;
        const r = await this.client.sync(b.anfrage);
        const a = r.daten!;
        const jetzt = this.jetzt();
        const erledigt = [...a.ok, ...a.doppelt];
        await this.db.$transaction(async (tx) => {
          if (erledigt.length) await tx.buchung.updateMany({ where: { uuid: { in: erledigt } }, data: { gesendetAm: jetzt } });
          for (const f of a.fehler) await tx.buchung.updateMany({ where: { uuid: f.uuid }, data: { fehlerCode: f.code, fehlerText: f.message } });
          // Unbeantwortete UUIDs bleiben ungesendet (nächster Versuch)
          for (const [artikelId, seit] of b.ortStand) await tx.ortGeaendert.deleteMany({ where: { artikelId, seit: { lte: seit } } });
          for (const p of a.picklisten) {
            await tx.pickliste.updateMany({ where: { id: p.id }, data: { version: p.version, ergebnisGesendet: jetzt } });
          }
          // Picklisten ohne Antwort-Eintrag trotzdem als gesendet markieren (das ERP hat sie in der Transaktion verarbeitet)
          const ids = b.anfrage.picklisten.map((p) => p.id).filter((id) => !a.picklisten.some((x) => x.id === id));
          if (ids.length) await tx.pickliste.updateMany({ where: { id: { in: ids } }, data: { ergebnisGesendet: jetzt } });
          await tx.syncStatus.update({ where: { id: 1 }, data: { letzterPush: jetzt } });
        });
        gesendet += erledigt.length;
        fehlerhaft += a.fehler.length;
        const beantwortet = erledigt.length + a.fehler.length;
        if (b.anfrage.buchungen.length < MAX_BUCHUNGEN && b.anfrage.orte.length < MAX_ORTE && b.anfrage.picklisten.length < MAX_PICKLISTEN) break;
        if (beantwortet === 0 && b.anfrage.buchungen.length > 0) break; // keine Endlosschleife
      }
      await this.erfolg();
      return { ok: true, info: `${gesendet} Buchungen gesendet${fehlerhaft ? `, ${fehlerhaft} abgelehnt` : ""}` };
    } catch (e) {
      return this.fehler(e, "Push");
    }
  }

  /** Abgelehnte Buchung nach Korrektur wieder freigeben bzw. verwerfen. */
  async buchungFreigeben(uuid: string, artikelId?: number) {
    await this.db.buchung.update({ where: { uuid }, data: { fehlerCode: null, fehlerText: null, ...(artikelId ? { artikelId } : {}) } });
  }

  async buchungVerwerfen(uuid: string) {
    await this.db.buchung.update({ where: { uuid }, data: { gesendetAm: new Date(0), fehlerText: "verworfen" } });
  }
}

/** Hintergrund-Worker: Pull, Fallback, Push im Takt; Push-Debounce nach Picks. */
export class SyncWorker {
  private timer: NodeJS.Timeout | null = null;
  private debounce: NodeJS.Timeout | null = null;
  private laeuft = false;
  letzte = { artikel: 0, picklisten: 0, push: 0 };
  protokoll: { zeit: string; was: string; ergebnis: Ergebnis }[] = [];

  constructor(public dienst: SyncDienst) {}

  start() {
    if (this.timer) return;
    signale().on("push", (ms: number) => this.pushIn(ms));
    void this.dienst.statusPruefen().then((e) => this.log("Status", e));
    this.timer = setInterval(() => void this.tick(), 15_000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    this.timer = null;
  }

  pushIn(ms: number) {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.lauf("Push", () => this.dienst.push(), true), ms);
    this.debounce.unref?.();
  }

  private log(was: string, ergebnis: Ergebnis) {
    this.protokoll.unshift({ zeit: new Date().toISOString(), was, ergebnis });
    this.protokoll.length = Math.min(this.protokoll.length, 50);
    if (!ergebnis.ok) console.warn(`[sync] ${was}: ${ergebnis.fehler}`);
  }

  /** Einen Schritt ausführen; `erzwingen` ignoriert den Backoff (Button „Jetzt synchronisieren“). */
  async lauf(was: string, fn: () => Promise<Ergebnis>, erzwingen = false): Promise<Ergebnis> {
    if (!erzwingen) {
      const b = await this.dienst.bereit();
      if (!b.ja) return { ok: false, fehler: b.grund ?? "nicht bereit" };
    } else {
      const s = await this.dienst.status();
      if (s.apiGesperrt && was !== "Status") return { ok: false, fehler: "API-Version passt nicht, Sync gestoppt" };
    }
    const e = await fn();
    this.log(was, e);
    return e;
  }

  async tick() {
    if (this.laeuft) return;
    this.laeuft = true;
    try {
      const t = Date.now();
      const s = await this.dienst.status();
      if (t - this.letzte.artikel >= TAKT.artikelMs) {
        this.letzte.artikel = t;
        await this.lauf("Artikel", () => this.dienst.artikelHolen());
      }
      if (s.pickFallbackAn && t - this.letzte.picklisten >= TAKT.picklistenMs) {
        this.letzte.picklisten = t;
        await this.lauf("Picklisten", () => this.dienst.picklistenHolen());
      }
      if (t - this.letzte.push >= TAKT.pushMs) {
        this.letzte.push = t;
        if (!(await this.dienst.warteschlange()).leer) await this.lauf("Push", () => this.dienst.push());
      }
    } catch (e) {
      console.warn("[sync] tick", e);
    } finally {
      this.laeuft = false;
    }
  }

  /** Alles jetzt (Button in /sync). */
  async jetzt(): Promise<Ergebnis[]> {
    const out: Ergebnis[] = [];
    out.push(await this.lauf("Status", () => this.dienst.statusPruefen(), true));
    out.push(await this.lauf("Push", () => this.dienst.push(), true));
    out.push(await this.lauf("Artikel", () => this.dienst.artikelHolen(), true));
    const s = await this.dienst.status();
    if (s.pickFallbackAn) out.push(await this.lauf("Picklisten", () => this.dienst.picklistenHolen(), true));
    this.letzte = { artikel: Date.now(), picklisten: Date.now(), push: Date.now() };
    return out;
  }
}

export function erpClientAusEnv(): ErpClient {
  const basisUrl = process.env.ERP_URL ?? "";
  return new ErpClient({
    basisUrl,
    benutzer: process.env.ERP_USER ?? "",
    passwort: process.env.ERP_APP_PASSWORD ?? "",
    drossel: new Drossel(drosselAbstand(basisUrl, process.env.ERP_MIN_ABSTAND_MS)),
  });
}

/**
 * Abstand zwischen ERP-Requests: immer 10 s. Nur gegen einen ERP-Mock auf localhost
 * (Simulator) darf ERP_MIN_ABSTAND_MS ihn verkürzen, nie gegen das echte ERP.
 */
export function drosselAbstand(basisUrl: string, wunsch?: string): number {
  const STANDARD = 10_000;
  if (!wunsch) return STANDARD;
  try {
    const host = new URL(basisUrl).hostname;
    if (host === "localhost" || host === "127.0.0.1") return Math.max(0, Number(wunsch) || 0);
  } catch {}
  return STANDARD;
}

export const syncWorker = () => einmal("syncWorker", () => new SyncWorker(new SyncDienst(erpClientAusEnv())));
