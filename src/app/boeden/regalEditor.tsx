"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { holen } from "@/components/holen";
import { Meldung } from "@/components/Meldung";
import { RegalAnsicht, type RegalSektionen } from "@/components/RegalAnsicht";
import { gleichmaessig, IVAR_HOEHEN, IVAR_TIEFEN, lichteHoehen, pruefeSektion, STANDARD_SEKTION } from "@/lib/domain/regal";
import type { RegalDaten } from "@/components/RegalLive";

interface BodenEntwurf {
  key: string;
  id: string | null; // vorhandener Boden
  hoeheUeberBodenMm: number;
  zone: string | null;
}

interface SektionEntwurf {
  id: string;
  neu: boolean;
  breiteMm: number;
  tiefeMm: number;
  hoeheMm: number;
  bodenStaerkeMm: number;
  obenFreiMm: number;
  boeden: BodenEntwurf[];
}

let zaehler = 0;
const schluessel = () => `n${++zaehler}`;

function ausDaten(d: RegalSektionen): SektionEntwurf[] {
  return d.map((s) => ({
    id: s.sektion,
    neu: false,
    breiteMm: s.breiteMm,
    tiefeMm: s.tiefeMm,
    hoeheMm: s.hoeheMm,
    bodenStaerkeMm: s.bodenStaerkeMm,
    obenFreiMm: s.obenFreiMm,
    boeden: s.boeden.map((b) => ({ key: b.id, id: b.id, hoeheUeberBodenMm: b.hoeheUeberBodenMm, zone: b.zone })),
  }));
}

/** Böden einer Sektion von unten nach oben mit ihrer künftigen Nummer. */
function nummeriert(s: SektionEntwurf) {
  const sortiert = [...s.boeden].sort((a, b) => a.hoeheUeberBodenMm - b.hoeheUeberBodenMm);
  const lichte = lichteHoehen(s, sortiert.map((b) => b.hoeheUeberBodenMm));
  return sortiert.map((b, i) => ({ ...b, neueId: `${s.id}${i + 1}`, lichteMm: lichte[i] }));
}

/**
 * Regalaufbau: Sektionen (IVAR-Felder) mit Breite, Tiefe, Höhe der Seitenteile und den Höhen der Böden.
 * Daraus berechnet der Hub Länge, Tiefe und lichte Höhe jedes Bodens. Vorschau maßstäblich mit den eingelagerten Behältern.
 */
export function RegalEditor({ onGespeichert }: { onGespeichert?: () => void }) {
  const [daten, setDaten] = useState<RegalDaten | null>(null);
  const [entwurf, setEntwurf] = useState<SektionEntwurf[]>([]);
  const [offen, setOffen] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: "ok" | "fehler" | "warnung" } | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  const laden = useCallback(async () => {
    const d = await holen<RegalDaten>("/api/ui/regal");
    setDaten(d);
    setEntwurf(ausDaten(d.sektionen));
    if (d.sektionen.length === 0 || d.sektionen.some((s) => !s.gespeichert)) setOffen(true);
  }, []);
  useEffect(() => {
    laden().catch(() => {});
  }, [laden]);

  const fehler = useMemo(() => {
    const f = entwurf.flatMap((s) => pruefeSektion(s.id, s, s.boeden.map((b) => b.hoeheUeberBodenMm)));
    const ids = entwurf.map((s) => s.id);
    if (new Set(ids).size !== ids.length) f.push("Sektionsbuchstabe doppelt");
    for (const s of entwurf) if (!/^[A-Z]$/.test(s.id)) f.push(`Sektion "${s.id}": ein Buchstabe A–Z`);
    for (const s of entwurf) for (const b of s.boeden) if (!Number.isFinite(b.hoeheUeberBodenMm)) f.push(`${s.id}: Höhe fehlt`);
    return f;
  }, [entwurf]);

  // Vorschau: Entwurf mit den Behältern der vorhandenen Böden
  const vorschau: RegalSektionen = useMemo(() => {
    const alteBoeden = new Map((daten?.sektionen ?? []).flatMap((s) => s.boeden.map((b) => [b.id, b] as const)));
    return entwurf.map((s, i) => ({
      sektion: s.id,
      reihenfolge: i,
      gespeichert: true,
      breiteMm: s.breiteMm || 0,
      tiefeMm: s.tiefeMm || 0,
      hoeheMm: Math.max(s.hoeheMm || 0, ...s.boeden.map((b) => (b.hoeheUeberBodenMm || 0) + s.bodenStaerkeMm)),
      bodenStaerkeMm: s.bodenStaerkeMm || 0,
      obenFreiMm: s.obenFreiMm || 0,
      boeden: nummeriert(s)
        .map((b) => {
          const alt = b.id ? alteBoeden.get(b.id) : undefined;
          return {
            id: b.neueId,
            ebene: 0,
            zone: b.zone,
            hoeheUeberBodenMm: b.hoeheUeberBodenMm || 0,
            geschaetzt: false,
            laengeMm: s.breiteMm,
            hoeheMm: b.lichteMm,
            tiefeMm: s.tiefeMm,
            ledKette: alt?.ledKette ?? "A",
            ledStart: alt?.ledStart ?? 0,
            ledAnzahl: alt?.ledAnzahl ?? 0,
            offsetMm: alt?.offsetMm ?? 0,
            richtung: alt?.richtung ?? 1,
            behaelter: alt?.behaelter ?? [],
          };
        })
        .reverse(),
    }));
  }, [entwurf, daten]);

  const aendern = (i: number, f: (s: SektionEntwurf) => SektionEntwurf) => setEntwurf((e) => e.map((s, k) => (k === i ? f(s) : s)));

  function sektionDazu() {
    const letzte = entwurf.at(-1);
    const frei = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").find((c) => !entwurf.some((s) => s.id === c)) ?? "Z";
    const basis = letzte ?? { ...STANDARD_SEKTION, boeden: [] };
    const anzahl = letzte?.boeden.length || 6;
    setEntwurf((e) => [
      ...e,
      {
        id: frei,
        neu: true,
        breiteMm: basis.breiteMm,
        tiefeMm: basis.tiefeMm,
        hoeheMm: basis.hoeheMm,
        bodenStaerkeMm: basis.bodenStaerkeMm,
        obenFreiMm: basis.obenFreiMm,
        boeden: gleichmaessig(basis, anzahl).map((h) => ({ key: schluessel(), id: null, hoeheUeberBodenMm: h, zone: null })),
      },
    ]);
  }

  async function speichern() {
    setLaeuft(true);
    setMeldung(null);
    try {
      const r = await holen<{ umbenannt: { von: string; nach: string }[]; neu: string[]; geloescht: string[] }>("/api/ui/regal/aufbau", {
        daten: {
          sektionen: entwurf.map((s, i) => ({
            id: s.id,
            reihenfolge: i,
            breiteMm: s.breiteMm,
            tiefeMm: s.tiefeMm,
            hoeheMm: s.hoeheMm,
            bodenStaerkeMm: s.bodenStaerkeMm,
            obenFreiMm: s.obenFreiMm,
            boeden: s.boeden.map((b) => ({ id: b.id, hoeheUeberBodenMm: b.hoeheUeberBodenMm, zone: b.zone })),
          })),
        },
      });
      const teile = ["Regal gespeichert."];
      if (r.umbenannt.length) teile.push(`Umbenannt: ${r.umbenannt.map((u) => `${u.von}→${u.nach}`).join(", ")} (Etiketten mit Platz ggf. neu drucken).`);
      if (r.neu.length) teile.push(`Neu: ${r.neu.join(", ")}, LEDs bitte unten kalibrieren.`);
      if (r.geloescht.length) teile.push(`Entfernt: ${r.geloescht.join(", ")}.`);
      setMeldung({ text: teile.join(" "), art: "ok" });
      await laden();
      onGespeichert?.();
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    } finally {
      setLaeuft(false);
    }
  }

  if (!daten) return null;

  return (
    <div className="karte flex flex-col gap-3">
      <button className="flex items-baseline gap-2 text-left" onClick={() => setOffen((o) => !o)} aria-expanded={offen}>
        <h2 className="font-semibold">Regalaufbau</h2>
        <span className="text-sm text-stone-500">
          {daten.sektionen.length} Sektionen · {daten.sektionen.reduce((n, s) => n + s.boeden.length, 0)} Böden
        </span>
        <span className="ml-auto text-stone-500">{offen ? "▲" : "▼"}</span>
      </button>

      {offen && (
        <>
          <p className="text-sm text-stone-500">
            Alle Maße in mm. Höhe eines Bodens = Oberkante über dem Fußboden. Daraus ergeben sich Länge, Tiefe und lichte Höhe jedes Bodens. Die Böden
            werden je Sektion von unten nach oben nummeriert (A1 = unten). Behälter und LED-Einstellungen bleiben beim Boden, auch wenn sich seine Nummer ändert.
          </p>

          <div className="rounded-lg bg-stone-100 p-2 dark:bg-stone-950">
            <RegalAnsicht sektionen={vorschau} className="h-auto max-h-[50vh] w-full" />
          </div>

          {entwurf.map((s, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-lg border border-stone-200 p-3 dark:border-stone-800">
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2">
                  <span className="etikett">Sektion</span>
                  <input
                    className="eingabe w-14 text-center font-mono"
                    value={s.id}
                    disabled={!s.neu}
                    maxLength={1}
                    onChange={(e) => aendern(i, (x) => ({ ...x, id: e.target.value.toUpperCase() }))}
                  />
                </label>
                <div className="ml-auto flex gap-1">
                  <button className="knopf-leise min-h-9 px-2" disabled={i === 0} onClick={() => setEntwurf((e) => [...e.slice(0, i - 1), e[i], e[i - 1], ...e.slice(i + 1)])} aria-label="nach links">
                    ←
                  </button>
                  <button className="knopf-leise min-h-9 px-2" disabled={i === entwurf.length - 1} onClick={() => setEntwurf((e) => [...e.slice(0, i), e[i + 1], e[i], ...e.slice(i + 2)])} aria-label="nach rechts">
                    →
                  </button>
                  <button className="knopf-leise min-h-9 px-2 text-lw-rot" onClick={() => setEntwurf((e) => e.filter((_, k) => k !== i))}>
                    Entfernen
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Feld label="Breite innen" wert={s.breiteMm} onWert={(n) => aendern(i, (x) => ({ ...x, breiteMm: n }))} />
                <Feld label="Tiefe" wert={s.tiefeMm} onWert={(n) => aendern(i, (x) => ({ ...x, tiefeMm: n }))} vorschlaege={IVAR_TIEFEN} />
                <Feld label="Höhe Seitenteil" wert={s.hoeheMm} onWert={(n) => aendern(i, (x) => ({ ...x, hoeheMm: n }))} vorschlaege={IVAR_HOEHEN} />
                <Feld label="Bodenstärke" wert={s.bodenStaerkeMm} onWert={(n) => aendern(i, (x) => ({ ...x, bodenStaerkeMm: n }))} />
                <Feld label="Frei über oberstem" wert={s.obenFreiMm} onWert={(n) => aendern(i, (x) => ({ ...x, obenFreiMm: n }))} />
              </div>

              <div className="flex flex-col gap-1">
                <span className="etikett">Böden (Oberkante über Fußboden)</span>
                {nummeriert(s)
                  .reverse()
                  .map((b) => (
                    <div key={b.key} className="flex items-center gap-2">
                      <span className="w-16 shrink-0 font-mono text-sm font-semibold">
                        {b.neueId}
                        {b.id && b.id !== b.neueId && <span className="block text-[10px] font-normal text-stone-500">war {b.id}</span>}
                        {!b.id && <span className="block text-[10px] font-normal text-lw-gruen">neu</span>}
                      </span>
                      <input
                        className="eingabe min-h-9 w-24 py-1"
                        inputMode="numeric"
                        aria-label={`Höhe ${b.neueId}`}
                        value={Number.isFinite(b.hoeheUeberBodenMm) ? b.hoeheUeberBodenMm : ""}
                        onChange={(e) => {
                          const n = parseInt(e.target.value, 10);
                          aendern(i, (x) => ({ ...x, boeden: x.boeden.map((y) => (y.key === b.key ? { ...y, hoeheUeberBodenMm: n } : y)) }));
                        }}
                      />
                      <span className={`text-xs ${b.lichteMm < 100 ? "text-lw-rot" : "text-stone-500"}`}>lichte Höhe {b.lichteMm} mm</span>
                      <button
                        className="ml-auto px-2 text-stone-500"
                        aria-label={`${b.neueId} entfernen`}
                        onClick={() => aendern(i, (x) => ({ ...x, boeden: x.boeden.filter((y) => y.key !== b.key) }))}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button className="knopf-leise min-h-9 flex-1" onClick={() => aendern(i, bodenDazu)}>
                    + Boden
                  </button>
                  <button
                    className="knopf-leise min-h-9 flex-1"
                    title="Höhen gleichmäßig verteilen: unterster Boden 100 mm über dem Fußboden, oberster bündig mit dem Seitenteil"
                    onClick={() =>
                      aendern(i, (x) => {
                        const sortiert = [...x.boeden].sort((a, b) => a.hoeheUeberBodenMm - b.hoeheUeberBodenMm);
                        const h = gleichmaessig(x, sortiert.length);
                        return { ...x, boeden: sortiert.map((b, k) => ({ ...b, hoeheUeberBodenMm: h[k] })) };
                      })
                    }
                  >
                    Gleichmäßig verteilen
                  </button>
                </div>
              </div>
            </div>
          ))}

          <button className="knopf-leise" onClick={sektionDazu}>
            + Sektion
          </button>

          {fehler.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-lw-rot">
              {fehler.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
          <Meldung text={meldung?.text ?? null} art={meldung?.art} />
          <div className="flex gap-2">
            <button className="knopf flex-1" disabled={fehler.length > 0 || laeuft} onClick={speichern}>
              Regal speichern
            </button>
            <button className="knopf-leise" onClick={() => daten && setEntwurf(ausDaten(daten.sektionen))}>
              Verwerfen
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Neuer Boden in der Mitte der größten Lücke (oder über dem obersten). */
function bodenDazu(s: SektionEntwurf): SektionEntwurf {
  const p = s.boeden.map((b) => b.hoeheUeberBodenMm).filter(Number.isFinite).sort((a, b) => a - b);
  let h = 100;
  if (p.length) {
    const kandidaten = p.slice(1).map((x, i) => ({ mitte: Math.round((p[i] + x) / 2), luecke: x - p[i] }));
    const oben = { mitte: Math.min(s.hoeheMm - s.bodenStaerkeMm, p.at(-1)! + 300), luecke: s.hoeheMm - s.bodenStaerkeMm - p.at(-1)! };
    const beste = [...kandidaten, oben].sort((a, b) => b.luecke - a.luecke)[0];
    h = beste.mitte;
  }
  return { ...s, boeden: [...s.boeden, { key: schluessel(), id: null, hoeheUeberBodenMm: h, zone: null }] };
}

function Feld({ label, wert, onWert, vorschlaege }: { label: string; wert: number; onWert: (n: number) => void; vorschlaege?: number[] }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="etikett">{label}</span>
      <input className="eingabe min-h-9 py-1" inputMode="numeric" value={Number.isFinite(wert) ? wert : ""} onChange={(e) => onWert(parseInt(e.target.value, 10))} />
      {vorschlaege && (
        <span className="flex gap-1">
          {vorschlaege.map((v) => (
            <button key={v} type="button" className={`rounded px-1.5 text-xs ${v === wert ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "bg-stone-100 dark:bg-stone-800"}`} onClick={() => onWert(v)}>
              {v}
            </button>
          ))}
        </span>
      )}
    </label>
  );
}
