"use client";

/** fetch mit JSON und lesbarer Fehlermeldung aus dem API-Fehlerformat. */
export async function holen<T = unknown>(url: string, opt: { methode?: string; daten?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const r = await fetch(url, {
    method: opt.methode ?? (opt.daten !== undefined ? "POST" : "GET"),
    headers: opt.daten !== undefined ? { "content-type": "application/json" } : undefined,
    body: opt.daten !== undefined ? JSON.stringify(opt.daten) : undefined,
    signal: opt.signal,
    cache: "no-store",
  });
  if (r.status === 401) {
    window.location.href = `/login?weiter=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    throw new Error("Nicht angemeldet");
  }
  const text = await r.text();
  const json = text ? JSON.parse(text) : null;
  if (!r.ok) throw new ApiFehler(json?.message ?? `Fehler ${r.status}`, json?.code ?? "unbekannt", r.status);
  return json as T;
}

export class ApiFehler extends Error {
  constructor(message: string, public code: string, public status: number) {
    super(message);
  }
}
