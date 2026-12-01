"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BehaelterInhalt } from "@/components/BehaelterInhalt";
import { ApiFehler, holen } from "@/components/holen";
import { Meldung } from "@/components/Meldung";
import { Scanner } from "@/components/Scanner";
import type { BehaelterDaten, BehaelterTyp, PlatzAntwort } from "@/components/typen";

/** Geführter Ablauf: Behälter → Maße/Tara → Inhalt → Platz suchen → Bestätigen. */
export function Einlagern() {
  const router = useRouter();
  const sp = useSearchParams();
  const id = sp.get("behaelter");
  const [b, setB] = useState<BehaelterDaten | null>(null);
  const [unbekannt, setUnbekannt] = useState(false);
  const [typen, setTypen] = useState<BehaelterTyp[]>([]);
  const [platz, setPlatz] = useState<PlatzAntwort | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; art: "ok" | "fehler" | "warnung" | "info" } | null>(null);
  const fehler = useCallback((text: string) => setMeldung({ text, art: "fehler" }), []);

  const laden = useCallback(async (bid: string) => {
    setMeldung(null);
    setPlatz(null);
    try {
      setB(await holen<BehaelterDaten>(`/api/ui/behaelter/${bid}`));
      setUnbekannt(false);
    } catch (e) {
      if (e instanceof ApiFehler && e.status === 404) {
        setB(null);
        setUnbekannt(true);
      } else fehler((e as Error).message);
    }
  }, [fehler]);

  useEffect(() => {
    holen<{ typen: BehaelterTyp[] }>("/api/ui/typen").then((r) => setTypen(r.typen)).catch(() => {});
  }, []);

  useEffect(() => {
    if (id) laden(id);
    else {
      setB(null);
      setUnbekannt(false);
      setPlatz(null);
    }
  }, [id, laden]);

  // Reservierung aus einem vorherigen Besuch übernehmen
  useEffect(() => {
    if (b?.reservierung && !platz) {
      setPlatz({ art: "platz", boden: b.reservierung.boden, startMm: b.reservierung.startMm, gedreht: false, reserviertBis: b.reservierung.bis, text: `Karton auf ${b.reservierung.text} stellen` });
    }
  }, [b, platz]);

  async function anlegen(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : null);
    const typId = num("typId");
    try {
      const neu = await holen<BehaelterDaten>(`/api/ui/behaelter/${id}`, {
        daten: {
          typId,
          breiteMm: typId ? null : num("breiteMm"),
          hoeheMm: typId ? null : num("hoeheMm"),
          tiefeMm: typId ? null : num("tiefeMm"),
          drehbar: typId ? null : f.get("drehbar") === "on",
          taraG: num("taraG"),
        },
      });
      setB(neu);
      setUnbekannt(false);
    } catch (err) {
      fehler((err as Error).message);
    }
  }

  async function suchen() {
    if (!b) return;
    try {
      const r = await holen<PlatzAntwort>("/api/station/platz/suche", { daten: { behaelterId: b.id } });
      setPlatz(r);
      setMeldung(r.art === "platz" ? null : { text: r.text, art: "warnung" });
    } catch (e) {
      fehler((e as Error).message);
    }
  }

  async function bestaetigen() {
    if (!b) return;
    try {
      await holen("/api/station/platz/bestaetigen", { daten: { behaelterId: b.id } });
      setMeldung({ text: `${b.id} eingelagert`, art: "ok" });
      setPlatz(null);
      await laden(b.id);
    } catch (e) {
      fehler((e as Error).message);
    }
  }

  async function abbrechen() {
    if (!b) return;
    await holen("/api/station/platz/freigeben", { daten: { behaelterId: b.id } }).catch(() => {});
    setPlatz(null);
    await laden(b.id);
  }

  if (!id) {
    return (
      <div className="karte flex flex-col gap-3">
        <h2 className="font-semibold">Behälter scannen</h2>
        <Scanner onId={(x) => router.push(`/einlagern?behaelter=${x}`)} />
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <h2 className="font-mono text-xl font-semibold">{id}</h2>
        <button className="ml-auto text-sm underline" onClick={() => router.push("/einlagern")}>anderer Behälter</button>
      </div>
      <Meldung text={meldung?.text ?? null} art={meldung?.art} />

      {unbekannt && (
        <form onSubmit={anlegen} className="karte flex flex-col gap-3">
          <h3 className="font-semibold">Neuer Behälter</h3>
          <label className="etikett" htmlFor="typId">Typ</label>
          <select id="typId" name="typId" className="eingabe" defaultValue="">
            <option value="">eigene Maße</option>
            {typen.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.breiteMm}×{t.hoeheMm}×{t.tiefeMm})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input name="breiteMm" className="eingabe" inputMode="numeric" placeholder="Breite" aria-label="Breite in mm" />
            <input name="hoeheMm" className="eingabe" inputMode="numeric" placeholder="Höhe" aria-label="Höhe in mm" />
            <input name="tiefeMm" className="eingabe" inputMode="numeric" placeholder="Tiefe" aria-label="Tiefe in mm" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="drehbar" /> drehbar
          </label>
          <input name="taraG" className="eingabe" inputMode="decimal" placeholder="Tara in g (optional, sonst an der Waage)" />
          <button className="knopf">Anlegen</button>
        </form>
      )}

      {b && (
        <>
          <div className="karte flex flex-col gap-1 text-sm">
            <div>
              <span className="etikett">Status </span>
              {b.status}
              {b.platz && <> · <b>{b.platz.text}</b></>}
            </div>
            <div>
              <span className="etikett">Maße </span>
              {b.masse ? `${b.masse.breiteMm} × ${b.masse.hoeheMm} × ${b.masse.tiefeMm} mm${b.masse.drehbar ? ", drehbar" : ""}` : "fehlen"}
              {b.typ && ` (${b.typ.name})`}
            </div>
            <div>
              <span className="etikett">Tara </span>
              {b.taraG != null ? `${b.taraG.toFixed(0)} g` : "fehlt (an der Waage leer auflegen)"}
            </div>
          </div>

          <div className="karte flex flex-col gap-3">
            <h3 className="font-semibold">Inhalt</h3>
            <BehaelterInhalt b={b} onNeu={setB} onFehler={fehler} />
          </div>

          <div className="karte flex flex-col gap-3">
            <h3 className="font-semibold">Platz</h3>
            {platz?.art === "platz" ? (
              <>
                <p className="text-3xl font-bold">{platz.boden} · {platz.startMm} mm</p>
                {platz.gedreht && <p className="font-semibold text-lw-gelb">Karton gedreht hinstellen</p>}
                <p className="text-sm text-stone-500">LED blinkt grün. Reserviert bis {new Date(platz.reserviertBis).toLocaleTimeString("de-DE")}.</p>
                <div className="flex gap-2">
                  <button className="knopf-gruen flex-1" onClick={bestaetigen}>Steht</button>
                  <button className="knopf-leise" onClick={abbrechen}>Abbrechen</button>
                </div>
              </>
            ) : (
              <button className="knopf" onClick={suchen} disabled={!b.masse}>
                {b.platz ? "Umlagern: neuen Platz suchen" : "Platz suchen"}
              </button>
            )}
            {b.platz && (
              <button className="knopf-leise" onClick={() => holen(`/api/ui/behaelter/${b.id}/zeigen`, { daten: {} })}>
                Am Regal zeigen
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
