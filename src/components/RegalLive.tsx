"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { holen } from "./holen";
import { useLive } from "./useLive";
import { LED_FARBE, RegalAnsicht, type RegalSektionen } from "./RegalAnsicht";
import { ledPositionen, segmentZweck, type LedSegmentAnzeige } from "@/lib/domain/regal";

export interface RegalDaten {
  sektionen: RegalSektionen;
  leds: { segmente: LedSegmentAnzeige[]; jetzt: number };
  geraete: { mqttVerbunden: boolean; regal: string; station: string };
}

/**
 * Regal-Ansicht mit Live-Daten: lädt /api/ui/regal, hört auf den SSE-Stream (LED-Änderungen,
 * Behälter) und lädt bei Änderungen nach. Darunter: was gerade leuchtet, und Details zum gewählten Behälter.
 */
export function RegalLive({ start, hervor }: { start: RegalDaten; hervor?: Set<string> }) {
  const [daten, setDaten] = useState(start);
  const [segmente, setSegmente] = useState(start.leds.segmente);
  const [versatz, setVersatz] = useState(start.leds.jetzt - Date.now());
  const [fokus, setFokus] = useState<string | null>(null);
  const [auswahl, setAuswahl] = useState<string | null>(null);
  const [, setTakt] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const neuLaden = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      holen<RegalDaten>("/api/ui/regal")
        .then((d) => {
          setDaten(d);
          setSegmente(d.leds.segmente);
          setVersatz(d.leds.jetzt - Date.now());
        })
        .catch(() => {});
    }, 300);
  }, []);

  const { geraete, verbunden } = useLive({
    leds: (d) => {
      setSegmente(d.segmente);
      setVersatz(d.jetzt - Date.now());
      neuLaden(); // LEDs ändern sich fast immer zusammen mit Behältern (Platz, Einlagern, Pick)
    },
    behaelter: neuLaden,
  });

  // Ablaufende Segmente ausblenden und Restzeiten zählen
  const mitAblauf = segmente.some((s) => s.bisMs != null);
  useEffect(() => {
    if (!mitAblauf) return;
    const i = setInterval(() => setTakt((n) => n + 1), 1000);
    return () => clearInterval(i);
  }, [mitAblauf]);
  // Zur Sicherheit alle 30 s neu laden (z. B. nach Sync oder Änderungen auf einem anderen Gerät)
  useEffect(() => {
    const i = setInterval(neuLaden, 30_000);
    return () => clearInterval(i);
  }, [neuLaden]);

  const jetzt = Date.now() + versatz;
  const aktiv = segmente.filter((s) => s.bisMs == null || s.bisMs > jetzt);
  const g = geraete ?? daten.geraete;
  const sektionen = daten.sektionen;

  const gewaehlt = useMemo(() => {
    for (const s of sektionen)
      for (const b of s.boeden) {
        const x = b.behaelter.find((y) => y.id === auswahl && !y.reserviert) ?? b.behaelter.find((y) => y.id === auswahl);
        if (x) return { ...x, boden: b.id };
      }
    return null;
  }, [sektionen, auswahl]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {sektionen.length > 1 && (
          <div className="flex gap-1" role="group" aria-label="Sektion">
            {[null, ...sektionen.map((s) => s.sektion)].map((s) => (
              <button
                key={s ?? "alle"}
                onClick={() => setFokus(s)}
                className={`rounded-full px-3 py-1 ${fokus === s ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "border border-stone-300 dark:border-stone-700"}`}
              >
                {s ?? "Alle"}
              </button>
            ))}
          </div>
        )}
        <span className="ml-auto flex items-center gap-3 text-xs text-stone-500">
          <Punkt an={verbunden} text="Live" />
          <Punkt an={g.regal === "online"} text={`Regal ${g.regal}`} />
        </span>
      </div>

      <div className="karte p-2">
        <RegalAnsicht sektionen={sektionen} segmente={aktiv} jetzt={jetzt} hervor={hervor} auswahl={auswahl} onWahl={(id) => setAuswahl((a) => (a === id ? null : id))} fokus={fokus} />
      </div>

      {gewaehlt && (
        <div className="karte flex flex-col gap-2">
          <div className="flex items-baseline gap-2">
            <span className="font-mono font-semibold">{gewaehlt.id}</span>
            <span className="text-sm text-stone-500">
              {gewaehlt.boden} · {gewaehlt.startMm} mm{gewaehlt.reserviert ? " · reserviert" : ""}
            </span>
            <button className="ml-auto text-sm text-stone-500" onClick={() => setAuswahl(null)} aria-label="Schließen">
              ✕
            </button>
          </div>
          {gewaehlt.inhalt.length === 0 ? (
            <p className="text-sm text-stone-500">leer</p>
          ) : (
            <ul className="text-sm">
              {gewaehlt.inhalt.map((i) => (
                <li key={i.sku} className="flex gap-2">
                  <span className="font-mono">{i.sku}</span>
                  <span className="truncate text-stone-500">{i.name}</span>
                  <span className="ml-auto font-semibold">{i.menge}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <button className="knopf-leise flex-1" onClick={() => holen(`/api/ui/behaelter/${gewaehlt.id}/zeigen`, { daten: {} }).catch(() => {})}>
              Am Regal zeigen
            </button>
            <Link className="knopf-leise flex-1" href={`/einlagern?behaelter=${gewaehlt.id}`}>
              Bearbeiten
            </Link>
          </div>
        </div>
      )}

      <Leuchtet segmente={aktiv} sektionen={sektionen} jetzt={jetzt} regalOnline={g.regal === "online"} />
    </div>
  );
}

function Punkt({ an, text }: { an: boolean; text: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`inline-block h-2 w-2 rounded-full ${an ? "bg-lw-gruen" : "bg-stone-400"}`} />
      {text}
    </span>
  );
}

/** Liste der aktiven LED-Bereiche: Zweck, Boden und Position, Kette und Indizes, Modus, Helligkeit, Restzeit. */
function Leuchtet({ segmente, sektionen, jetzt, regalOnline }: { segmente: LedSegmentAnzeige[]; sektionen: RegalSektionen; jetzt: number; regalOnline: boolean }) {
  const boeden = sektionen.flatMap((s) => s.boeden);
  return (
    <div className="karte flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 className="font-semibold">Leuchtet gerade</h2>
        <span className="text-xs text-stone-500">{regalOnline ? "so, wie der Hub es ans Regal sendet" : "Regal nicht verbunden: so würde es leuchten"}</span>
      </div>
      {segmente.length === 0 ? (
        <p className="text-sm text-stone-500">Alle LEDs aus.</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {[...segmente].reverse().map((s) => {
            const orte = boeden
              .filter((b) => b.ledKette === s.kette)
              .map((b) => {
                const treffer = ledPositionen(b).filter((l) => l.index >= s.von && l.index < s.von + s.anzahl);
                if (!treffer.length) return null;
                return `${b.id} ${Math.max(0, Math.round(treffer[0].mm))}–${Math.min(b.laengeMm, Math.round(treffer.at(-1)!.mm))} mm`;
              })
              .filter(Boolean);
            const rest = s.bisMs != null ? Math.max(0, Math.ceil((s.bisMs - jetzt) / 1000)) : null;
            return (
              <li key={s.schluessel} className="flex items-start gap-2">
                <span
                  className={`mt-1 inline-block h-3 w-3 shrink-0 rounded-full ${s.modus === "blink" ? "led-blink" : s.modus === "puls" ? "led-puls" : ""}`}
                  style={{ background: LED_FARBE[s.farbe], opacity: Math.max(0.35, (s.hell ?? 255) / 255) }}
                />
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium">{segmentZweck(s.schluessel)}</span>
                  <span className="text-xs text-stone-500">
                    {orte.length ? orte.join(", ") : "außerhalb aller Böden (Kalibrierung prüfen)"} · Kette {s.kette}, LED {s.von}–{s.von + s.anzahl - 1} ({s.anzahl})
                  </span>
                  <span className="text-xs text-stone-500">
                    {s.farbe}, {s.modus === "an" ? "dauerhaft" : s.modus}
                    {s.hell != null && s.hell < 255 ? `, gedimmt ${Math.round((s.hell / 255) * 100)} %` : ""}
                    {rest != null ? `, noch ${rest} s` : ""}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
