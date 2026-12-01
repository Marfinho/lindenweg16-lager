import { Drossel, type Prio } from "./drossel";
import type {
  ErpArtikelAntwort,
  ErpFehlerBody,
  ErpPickliste,
  ErpPicklistenAntwort,
  ErpStatus,
  EtikettenAnfrage,
  EtikettenAntwort,
  SyncAnfrage,
  SyncAntwort,
} from "./types";

export const HUB_VERSION = "0.1.0";

export class ErpFehler extends Error {
  constructor(
    message: string,
    /** HTTP-Status, 0 = Netzwerk/Timeout */
    public status: number,
    public code: string,
    public retryAfterS: number | null = null,
    public data: ErpFehlerBody["data"] = undefined,
  ) {
    super(message);
  }
  /** Lohnt sich ein späterer Versuch? (Netz, Timeout, 429, 5xx) */
  get voruebergehend() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface ErpAntwort<T> {
  status: number;
  etag: string | null;
  daten: T | null; // null bei 304
}

export interface ErpKonfig {
  basisUrl: string;
  benutzer: string;
  passwort: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  drossel?: Drossel;
}

/**
 * HTTP-Client für die Lager-API. Jeder Request läuft durch die Drossel (max. 1 pro 10 s),
 * hat 10 s Timeout und Basic-Auth mit dem Anwendungspasswort.
 */
export class ErpClient {
  readonly drossel: Drossel;
  private f: typeof fetch;
  private timeoutMs: number;
  /** Zähler für /sync (Anzeige) und Tests. */
  anfragen = 0;

  constructor(private k: ErpKonfig) {
    this.drossel = k.drossel ?? new Drossel();
    this.f = k.fetch ?? fetch;
    this.timeoutMs = k.timeoutMs ?? 10_000;
  }

  get konfiguriert() {
    return !!(this.k.basisUrl && this.k.benutzer && this.k.passwort);
  }

  private async anfrage<T>(methode: "GET" | "POST", pfad: string, opt: { etag?: string | null; body?: unknown; prio?: Prio } = {}): Promise<ErpAntwort<T>> {
    if (!this.konfiguriert) throw new ErpFehler("ERP-Zugang nicht konfiguriert (ERP_URL, ERP_USER, ERP_APP_PASSWORD)", 0, "nicht_konfiguriert");
    return this.drossel.ausfuehren(async () => {
      this.anfragen++;
      const headers: Record<string, string> = {
        authorization: `Basic ${Buffer.from(`${this.k.benutzer}:${this.k.passwort}`).toString("base64")}`,
        "user-agent": `lager-hub/${HUB_VERSION}`,
        accept: "application/json",
      };
      if (opt.body !== undefined) headers["content-type"] = "application/json; charset=utf-8";
      if (opt.etag) headers["if-none-match"] = opt.etag;
      let r: Response;
      try {
        r = await this.f(`${this.k.basisUrl.replace(/\/$/, "")}${pfad}`, {
          method: methode,
          headers,
          body: opt.body !== undefined ? JSON.stringify(opt.body) : undefined,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (e) {
        const msg = e instanceof Error && e.name === "TimeoutError" ? "Zeitüberschreitung (10 s)" : `Netzwerkfehler: ${(e as Error).message}`;
        throw new ErpFehler(msg, 0, "netzwerk");
      }
      const etag = r.headers.get("etag");
      if (r.status === 304) return { status: 304, etag: etag ?? opt.etag ?? null, daten: null };
      const text = await r.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        if (r.ok) throw new ErpFehler("Antwort ist kein JSON", r.status, "lager_intern");
      }
      if (!r.ok) {
        const b = (json ?? {}) as Partial<ErpFehlerBody>;
        const ra = r.headers.get("retry-after");
        const retry = ra ? Number(ra) : null;
        if (r.status === 429 && retry) this.drossel.pausieren(Date.now() + retry * 1000);
        throw new ErpFehler(b.message ?? `HTTP ${r.status}`, r.status, b.code ?? `http_${r.status}`, retry, b.data);
      }
      return { status: r.status, etag, daten: json as T };
    }, opt.prio ?? "normal");
  }

  status(prio: Prio = "normal") {
    return this.anfrage<ErpStatus>("GET", "/status", { prio });
  }

  artikel(p: { seit?: string | null; nach?: number | null; etag?: string | null }) {
    const q = new URLSearchParams({ limit: "500" });
    if (p.seit) q.set("seit", p.seit);
    if (p.nach) q.set("nach", String(p.nach));
    return this.anfrage<ErpArtikelAntwort>("GET", `/artikel?${q}`, { etag: p.etag });
  }

  picklisten(status: string, etag?: string | null) {
    return this.anfrage<ErpPicklistenAntwort>("GET", `/picklisten?status=${encodeURIComponent(status)}`, { etag });
  }

  pickliste(id: number, etag?: string | null) {
    return this.anfrage<ErpPickliste>("GET", `/picklisten/${id}`, { etag, prio: "hoch" });
  }

  picklisteStatus(id: number, status: "in_arbeit" | "offen", version: number) {
    return this.anfrage<ErpPickliste>("POST", `/picklisten/${id}/status`, { body: { status, version }, prio: "hoch" });
  }

  sync(body: SyncAnfrage) {
    return this.anfrage<SyncAntwort>("POST", "/sync", { body });
  }

  etiketten(body: EtikettenAnfrage) {
    return this.anfrage<EtikettenAntwort>("POST", "/etiketten", { body, prio: "hoch" });
  }
}
