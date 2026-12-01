"use client";

import { useState } from "react";
import { ArtikelWahl } from "./ArtikelWahl";
import { holen } from "./holen";
import { MengeFeld } from "./MengeFeld";
import type { BehaelterDaten } from "./typen";

/** Inhalt eines Behälters: Artikel zuordnen, Menge setzen (bestand/inventur/korrektur). */
export function BehaelterInhalt({
  b,
  onNeu,
  art = "bestand",
  onFehler,
}: {
  b: BehaelterDaten;
  onNeu: (b: BehaelterDaten) => void;
  art?: "bestand" | "inventur" | "korrektur";
  onFehler: (t: string) => void;
}) {
  const [waehlen, setWaehlen] = useState(false);
  const [mengen, setMengen] = useState<Record<number, number>>({});

  async function zuordnen(artikelId: number) {
    try {
      onNeu(await holen<BehaelterDaten>(`/api/ui/behaelter/${b.id}/artikel`, { daten: { artikelId } }));
      setWaehlen(false);
    } catch (e) {
      onFehler((e as Error).message);
    }
  }

  async function speichern(artikelId: number) {
    const menge = mengen[artikelId];
    if (menge == null) return;
    try {
      const r = await holen<{ delta: number; behaelter: BehaelterDaten }>(`/api/ui/behaelter/${b.id}/menge`, { daten: { artikelId, menge, art } });
      onNeu(r.behaelter);
      setMengen((m) => {
        const n = { ...m };
        delete n[artikelId];
        return n;
      });
    } catch (e) {
      onFehler((e as Error).message);
    }
  }

  async function entfernen(artikelId: number) {
    try {
      onNeu(await holen<BehaelterDaten>(`/api/ui/behaelter/${b.id}/artikel?artikelId=${artikelId}`, { methode: "DELETE" }));
    } catch (e) {
      onFehler((e as Error).message);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {b.inhalt.map((i) => (
        <div key={i.artikelId} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-3 dark:border-stone-800">
          <div className="flex items-baseline gap-2">
            <span className="font-mono font-semibold">{i.sku}</span>
            <span className="truncate text-sm text-stone-500">{i.name}</span>
            <span className="ml-auto text-sm">{i.menge} Stk</span>
          </div>
          {i.stueckgewichtG != null && <span className="text-xs text-stone-500">{i.stueckgewichtG.toFixed(2)} g/Stk (aus {i.referenzN} Stk)</span>}
          <MengeFeld wert={mengen[i.artikelId] ?? i.menge} onWert={(n) => setMengen((m) => ({ ...m, [i.artikelId]: n }))} />
          <div className="flex gap-2">
            <button className="knopf flex-1" disabled={mengen[i.artikelId] == null || mengen[i.artikelId] === i.menge} onClick={() => speichern(i.artikelId)}>
              {art === "inventur" ? "Zählung buchen" : art === "korrektur" ? "Korrigieren" : "Menge buchen"}
            </button>
            {i.menge === 0 && (
              <button className="knopf-leise" onClick={() => entfernen(i.artikelId)}>
                Entfernen
              </button>
            )}
          </div>
        </div>
      ))}
      {b.inhalt.length > 1 && <p className="text-xs text-stone-500">Mischbehälter: an der Waage wird nicht gezählt, Mengen hier eingeben.</p>}
      {waehlen ? (
        <div className="flex flex-col gap-2">
          <ArtikelWahl onWahl={(a) => zuordnen(a.id)} />
          <button className="knopf-leise" onClick={() => setWaehlen(false)}>Abbrechen</button>
        </div>
      ) : (
        <button className="knopf-leise" onClick={() => setWaehlen(true)}>
          + Artikel zuordnen
        </button>
      )}
    </div>
  );
}
