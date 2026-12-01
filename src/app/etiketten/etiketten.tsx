"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArtikelWahl, type ArtikelKurz } from "@/components/ArtikelWahl";
import { holen } from "@/components/holen";
import { Meldung } from "@/components/Meldung";
import type { BehaelterTyp } from "@/components/typen";

interface Etikett {
  behaelter_id: string;
  artikel_sku: string;
  artikel_name: string;
  zeile2: string;
  qr: string;
}

/** Neue Behälter-IDs erzeugen, Vorschau im Browser, Druck über die Druckwarteschlange des ERP. */
export function Etiketten() {
  const sp = useSearchParams();
  const [anzahl, setAnzahl] = useState(1);
  const [artikel, setArtikel] = useState<ArtikelKurz | null>(null);
  const [waehlen, setWaehlen] = useState(false);
  const [typen, setTypen] = useState<BehaelterTyp[]>([]);
  const [typId, setTypId] = useState<number | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [nachdruck, setNachdruck] = useState("");
  const [vorschau, setVorschau] = useState<Etikett[]>([]);
  const [meldung, setMeldung] = useState<{ text: string; art: "ok" | "fehler" } | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    holen<{ typen: BehaelterTyp[] }>("/api/ui/typen").then((r) => setTypen(r.typen)).catch(() => {});
    const sku = sp.get("sku");
    if (sku) {
      holen<{ artikel: ArtikelKurz[] }>(`/api/ui/artikel?q=${encodeURIComponent(sku)}`)
        .then((r) => setArtikel(r.artikel.find((a) => a.sku === sku) ?? null))
        .catch(() => {});
    }
  }, [sp]);

  useEffect(() => {
    if (ids.length === 0) return setVorschau([]);
    holen<{ etiketten: Etikett[] }>(`/api/ui/etiketten/vorschau?ids=${ids.join(",")}`)
      .then((r) => setVorschau(r.etiketten))
      .catch((e) => setMeldung({ text: (e as Error).message, art: "fehler" }));
  }, [ids]);

  async function erzeugen() {
    try {
      const r = await holen<{ ids: string[] }>("/api/ui/etiketten/neu", { daten: { anzahl, artikelId: artikel?.id ?? null, typId } });
      setIds(r.ids);
      setMeldung({ text: `${r.ids.length} Behälter angelegt: ${r.ids[0]}${r.ids.length > 1 ? ` … ${r.ids.at(-1)}` : ""}`, art: "ok" });
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    }
  }

  async function drucken() {
    setLaeuft(true);
    try {
      const r = await holen<{ jobs: { job_id: number; seiten: number }[] }>("/api/ui/etiketten/drucken", { daten: { ids } });
      setMeldung({ text: `An die Druckwarteschlange übergeben: ${r.jobs.map((j) => `Job ${j.job_id} (${j.seiten})`).join(", ")}`, art: "ok" });
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    }
    setLaeuft(false);
  }

  function nachdruckLaden() {
    const liste = nachdruck
      .split(/[\s,;]+/)
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean)
      .map((x) => (/^\d{1,6}$/.test(x) ? `L16-B-${x.padStart(6, "0")}` : x));
    setIds(liste);
  }

  return (
    <>
      <Meldung text={meldung?.text ?? null} art={meldung?.art} />
      <div className="karte flex flex-col gap-3">
        <h2 className="font-semibold">Neue Behälter</h2>
        <label className="flex items-center gap-2">
          <span className="etikett w-20">Anzahl</span>
          <input className="eingabe" inputMode="numeric" value={anzahl} onChange={(e) => setAnzahl(Math.min(200, Math.max(1, parseInt(e.target.value, 10) || 1)))} />
        </label>
        <div className="flex items-center gap-2">
          <span className="etikett w-20">Artikel</span>
          <button className="knopf-leise flex-1 justify-start" onClick={() => setWaehlen(!waehlen)}>
            {artikel ? `${artikel.sku} · ${artikel.name}` : "ohne (später zuordnen)"}
          </button>
          {artikel && <button className="text-sm underline" onClick={() => setArtikel(null)}>entfernen</button>}
        </div>
        {waehlen && <ArtikelWahl onWahl={(a) => { setArtikel(a); setWaehlen(false); }} />}
        <label className="flex items-center gap-2">
          <span className="etikett w-20">Typ</span>
          <select className="eingabe" value={typId ?? ""} onChange={(e) => setTypId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">ohne</option>
            {typen.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
        <button className="knopf" onClick={erzeugen}>IDs erzeugen</button>
      </div>

      <div className="karte flex flex-col gap-2">
        <h2 className="font-semibold">Nachdrucken</h2>
        <div className="flex gap-2">
          <input className="eingabe font-mono" placeholder="123, 124 oder L16-B-000125" value={nachdruck} onChange={(e) => setNachdruck(e.target.value)} />
          <button className="knopf-leise" onClick={nachdruckLaden}>Laden</button>
        </div>
      </div>

      {vorschau.length > 0 && (
        <>
          <div className="flex items-center gap-2">
            <h2 className="font-semibold">Vorschau ({vorschau.length})</h2>
            <button className="knopf ml-auto" onClick={drucken} disabled={laeuft}>
              {laeuft ? "Sende …" : `Drucken (${Math.ceil(vorschau.length / 50)} Job${vorschau.length > 50 ? "s" : ""})`}
            </button>
          </div>
          <p className="text-xs text-stone-500">Brother DK-11201, 90 × 29 mm. Das ERP rendert das PDF, der Druck-Agent holt den Job ab.</p>
          <div className="flex flex-col gap-2 overflow-x-auto">
            {vorschau.map((e) => (
              <div
                key={e.behaelter_id}
                className="flex shrink-0 items-center gap-[2mm] rounded border border-stone-300 bg-white text-black"
                style={{ width: "90mm", height: "29mm", padding: "2mm" }}
              >
                <div style={{ width: "22mm", height: "22mm" }} className="shrink-0 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: e.qr }} />
                <div className="flex min-w-0 flex-col leading-tight">
                  <span className="font-mono text-[15pt] font-bold">{e.behaelter_id}</span>
                  <span className="truncate text-[9pt]">{e.artikel_name}</span>
                  <span className="truncate text-[9pt] font-semibold">{e.artikel_sku}</span>
                  <span className="truncate text-[8pt]">{e.zeile2}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
