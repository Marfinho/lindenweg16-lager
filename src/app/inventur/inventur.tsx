"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { holen } from "@/components/holen";
import { Meldung } from "@/components/Meldung";

interface Zeile {
  id: string;
  status: string;
  platz: string | null;
  inhalt: { artikelId: number; sku: string; name: string; menge: number; letzteZaehlung: string | null; abweichung: number | null }[];
}

const tage = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : null);

export function Inventur() {
  const [liste, setListe] = useState<Zeile[]>([]);
  const [filter, setFilter] = useState<"alle" | "abweichung" | "alt">("alle");
  const [zaehlung, setZaehlung] = useState<Record<string, string>>({});
  const [meldung, setMeldung] = useState<{ text: string; art: "ok" | "fehler" } | null>(null);

  const laden = useCallback(() => holen<{ behaelter: Zeile[] }>("/api/ui/inventur").then((r) => setListe(r.behaelter)), []);
  useEffect(() => {
    laden();
  }, [laden]);

  async function buchen(b: string, artikelId: number) {
    const k = `${b}:${artikelId}`;
    const menge = parseInt(zaehlung[k] ?? "", 10);
    if (Number.isNaN(menge)) return;
    try {
      const r = await holen<{ delta: number }>(`/api/ui/behaelter/${b}/menge`, { daten: { artikelId, menge, art: "inventur" } });
      setMeldung({ text: r.delta === 0 ? "Zählung stimmt" : `Abweichung ${r.delta > 0 ? "+" : ""}${r.delta} gebucht`, art: "ok" });
      setZaehlung((z) => ({ ...z, [k]: "" }));
      laden();
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    }
  }

  const sichtbar = liste.filter((b) =>
    filter === "alle" ? true : filter === "abweichung" ? b.inhalt.some((i) => i.abweichung) : b.inhalt.some((i) => (tage(i.letzteZaehlung) ?? 999) > 90),
  );

  return (
    <>
      <div className="flex gap-2 text-sm">
        {(["alle", "abweichung", "alt"] as const).map((f) => (
          <button key={f} className={filter === f ? "knopf" : "knopf-leise"} onClick={() => setFilter(f)}>
            {f === "alle" ? "Alle" : f === "abweichung" ? "Mit Abweichung" : "> 90 Tage"}
          </button>
        ))}
      </div>
      <Meldung text={meldung?.text ?? null} art={meldung?.art} />
      <p className="text-sm text-stone-500">
        Zählen an der Waage (Taste Inventur) oder hier eintippen. {sichtbar.length} Behälter.
      </p>
      <ul className="flex flex-col gap-2">
        {sichtbar.map((b) => (
          <li key={b.id} className="karte flex flex-col gap-2 p-3">
            <div className="flex items-baseline gap-2">
              <Link href={`/einlagern?behaelter=${b.id}`} className="font-mono font-semibold underline">{b.id}</Link>
              <span className="text-sm text-stone-500">{b.platz ?? b.status}</span>
            </div>
            {b.inhalt.length === 0 && <span className="text-sm text-stone-500">leer</span>}
            {b.inhalt.map((i) => {
              const k = `${b.id}:${i.artikelId}`;
              const t = tage(i.letzteZaehlung);
              return (
                <div key={i.artikelId} className="flex flex-wrap items-center gap-2">
                  <span className="font-mono">{i.sku}</span>
                  <span className="text-sm">{i.menge} Stk</span>
                  <span className="text-xs text-stone-500">
                    {t == null ? "nie gezählt" : t === 0 ? "heute gezählt" : `vor ${t} Tagen`}
                  </span>
                  {i.abweichung ? (
                    <span className={`text-xs font-semibold ${i.abweichung > 0 ? "text-lw-gruen" : "text-lw-rot"}`}>
                      {i.abweichung > 0 ? "+" : ""}
                      {i.abweichung}
                    </span>
                  ) : null}
                  <div className="ml-auto flex gap-1">
                    <input
                      className="eingabe w-20 text-center"
                      inputMode="numeric"
                      placeholder="Ist"
                      aria-label={`Gezählte Menge ${i.sku}`}
                      value={zaehlung[k] ?? ""}
                      onChange={(e) => setZaehlung((z) => ({ ...z, [k]: e.target.value.replace(/\D/g, "") }))}
                    />
                    <button className="knopf" disabled={!zaehlung[k]} onClick={() => buchen(b.id, i.artikelId)}>OK</button>
                  </div>
                </div>
              );
            })}
          </li>
        ))}
      </ul>
    </>
  );
}
