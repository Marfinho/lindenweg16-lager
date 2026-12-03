"use client";

import { useMemo } from "react";
import type { RegalBildDaten } from "@/lib/services/uebersicht";
import { ledAnzeige, ledPositionen, type LedSegmentAnzeige } from "@/lib/domain/regal";

export type RegalSektionen = RegalBildDaten;

/** Seitenteil (nur Darstellung). */
const PFOSTEN = 30;
/** Platz über dem Regal für die Sektionsnamen. */
const KOPF = 90;
const LED_R = 6;

export const LED_FARBE: Record<string, string> = { gruen: "#22c55e", blau: "#3b82f6", gelb: "#eab308", rot: "#ef4444" };

interface Props {
  sektionen: RegalSektionen;
  segmente?: LedSegmentAnzeige[];
  /** Zeitpunkt für den Ablauf der Segmente (Serverzeit). */
  jetzt?: number;
  /** Behälter hervorheben (Suche). */
  hervor?: Set<string>;
  auswahl?: string | null;
  onWahl?: (behaelterId: string) => void;
  /** Nur diese Sektion zeigen (Zoom). */
  fokus?: string | null;
  /** Bodennummern und LED-Punkte anzeigen. */
  leds?: boolean;
  className?: string;
}

/**
 * Maßstäbliche Vorderansicht des Regals (1 Einheit = 1 mm): Seitenteile, Böden in ihrer Höhe,
 * Behälter in Breite × Höhe und die LED-Leiste an der Vorderkante jedes Bodens.
 * Jede LED zeigt, was der Hub dem Regal gerade sendet, inklusive Blinken, Pulsieren und Dimmen.
 */
export function RegalAnsicht({ sektionen, segmente = [], jetzt, hervor, auswahl, onWahl, fokus, leds = true, className }: Props) {
  const layout = useMemo(() => {
    let x = 0;
    const H = Math.max(500, ...sektionen.map((s) => s.hoeheMm)) + KOPF;
    const teile = sektionen.map((s) => {
      const links = x;
      x += PFOSTEN + s.breiteMm;
      return { s, links, innen: links + PFOSTEN };
    });
    return { teile, breite: x + PFOSTEN, H };
  }, [sektionen]);

  if (sektionen.length === 0) return null;
  const { teile, breite, H } = layout;
  const t = jetzt ?? Date.now();

  const sicht = (() => {
    const f = teile.find((x) => x.s.sektion === fokus);
    if (!f) return `-10 0 ${breite + 20} ${H + 20}`;
    return `${f.links - 10} 0 ${f.s.breiteMm + 2 * PFOSTEN + 20} ${H + 20}`;
  })();

  return (
    <svg viewBox={sicht} className={className ?? "h-auto max-h-[75vh] w-full"} role="img" aria-label="Regalansicht" style={{ fontFamily: "ui-sans-serif, system-ui" }}>
      <defs>
        {Object.entries(LED_FARBE).map(([name, farbe]) => (
          <radialGradient key={name} id={`schein-${name}`}>
            <stop offset="0%" stopColor={farbe} stopOpacity={0.7} />
            <stop offset="100%" stopColor={farbe} stopOpacity={0} />
          </radialGradient>
        ))}
      </defs>

      {/* Fußboden */}
      <line x1={-10} x2={breite + 10} y1={H} y2={H} className="stroke-stone-400 dark:stroke-stone-600" strokeWidth={4} />

      {teile.map(({ s, links, innen }, i) => {
        const oben = H - s.hoeheMm;
        const rechtsHoeher = teile[i + 1]?.s.hoeheMm ?? 0;
        return (
          <g key={s.sektion}>
            {/* Seitenteile: links eigenes, rechts das gemeinsame mit der Nachbarsektion (die höhere zählt) */}
            <rect x={links} y={oben} width={PFOSTEN} height={s.hoeheMm} className="fill-amber-300/70 dark:fill-amber-900/70" rx={3} />
            <rect
              x={innen + s.breiteMm}
              y={H - Math.max(s.hoeheMm, rechtsHoeher)}
              width={PFOSTEN}
              height={Math.max(s.hoeheMm, rechtsHoeher)}
              className="fill-amber-300/70 dark:fill-amber-900/70"
              rx={3}
            />
            <text x={innen + s.breiteMm / 2} y={oben - 30} textAnchor="middle" fontSize={44} fontWeight={600} className="fill-stone-500">
              Sektion {s.sektion}
            </text>

            {s.boeden.map((b) => {
              const yOben = H - b.hoeheUeberBodenMm; // Oberkante des Bodens
              const staerke = Math.max(14, s.bodenStaerkeMm);
              const leds_ = leds ? ledPositionen(b).filter((l) => l.mm >= -LED_R && l.mm <= s.breiteMm + LED_R) : [];
              return (
                <g key={b.id}>
                  {/* Behälter */}
                  {b.behaelter.map((x) => {
                    const w = Math.max(4, x.breiteMm);
                    const h = Math.max(20, Math.min(x.hoeheMm || 100, b.hoeheMm + s.bodenStaerkeMm));
                    const fs = Math.max(16, Math.min(40, w / 6, h / 3));
                    const zeichen = Math.max(0, Math.floor(w / (fs * 0.62)) - 1);
                    const sku = x.inhalt[0]?.sku ?? "";
                    const text = sku.length > zeichen ? sku.slice(0, Math.max(0, zeichen - 1)) + "…" : sku;
                    const menge = x.inhalt.reduce((n, i) => n + i.menge, 0);
                    const gewaehlt = auswahl === x.id;
                    const klasse = x.reserviert
                      ? "fill-lw-gruen/15 stroke-lw-gruen"
                      : hervor?.has(x.id)
                        ? "fill-lw-blau/70 stroke-lw-blau"
                        : "fill-amber-100 stroke-amber-700/60 dark:fill-amber-800/50 dark:stroke-amber-500/60";
                    return (
                      <g
                        key={`${x.id}${x.reserviert ? "r" : ""}`}
                        onClick={() => onWahl?.(x.id)}
                        className={onWahl ? "cursor-pointer" : undefined}
                        role={onWahl ? "button" : undefined}
                        aria-label={`${x.id} ${sku}`}
                      >
                        <title>{`${x.id}${x.reserviert ? " (reserviert)" : ""}\n${b.id} · ${x.startMm} mm\n${x.inhalt.map((i) => `${i.menge}× ${i.sku}`).join("\n")}`}</title>
                        <rect
                          x={innen + x.startMm}
                          y={yOben - h}
                          width={w}
                          height={h}
                          rx={4}
                          className={klasse}
                          strokeWidth={gewaehlt ? 8 : 2}
                          strokeDasharray={x.reserviert ? "14 8" : undefined}
                          style={gewaehlt ? { stroke: "currentColor" } : undefined}
                        />
                        {!x.reserviert && zeichen >= 2 && (
                          <text x={innen + x.startMm + 6} y={yOben - h + fs + 4} fontSize={fs} fontWeight={600} className={hervor?.has(x.id) ? "fill-white" : "fill-stone-800 dark:fill-amber-50"}>
                            {text}
                          </text>
                        )}
                        {!x.reserviert && zeichen >= 2 && h > fs * 2.6 && x.inhalt.length > 0 && (
                          <text x={innen + x.startMm + 6} y={yOben - h + 2 * fs + 10} fontSize={fs * 0.85} className={hervor?.has(x.id) ? "fill-white" : "fill-stone-600 dark:fill-amber-100"}>
                            {menge} Stk{x.inhalt.length > 1 ? ` · ${x.inhalt.length} Art.` : ""}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Boden */}
                  <rect x={innen} y={yOben} width={s.breiteMm} height={staerke} className="fill-amber-200 stroke-amber-700/40 dark:fill-amber-900 dark:stroke-amber-600/40" strokeWidth={1.5} />
                  <text x={innen - 8} y={yOben + staerke / 2 + 1} textAnchor="end" dominantBaseline="middle" fontSize={26} fontWeight={600} className="fill-stone-600 dark:fill-stone-300">
                    {b.id}
                  </text>
                  {b.geschaetzt && (
                    <text x={innen + s.breiteMm - 6} y={yOben - 8} textAnchor="end" fontSize={20} className="fill-stone-400">
                      Höhe geschätzt
                    </text>
                  )}

                  {/* LED-Leiste an der Vorderkante */}
                  {leds_.map((l) => {
                    const seg = ledAnzeige(segmente, b.ledKette, l.index, t);
                    const cx = innen + l.mm;
                    const cy = yOben + staerke / 2;
                    if (!seg) return <circle key={l.index} cx={cx} cy={cy} r={LED_R - 1.5} className="fill-stone-500/40" />;
                    const deckkraft = Math.max(0.35, (seg.hell ?? 255) / 255);
                    const anim = seg.modus === "blink" ? "led-blink" : seg.modus === "puls" ? "led-puls" : undefined;
                    return (
                      <g key={l.index} className={anim} opacity={deckkraft}>
                        <circle cx={cx} cy={cy - 10} r={26} fill={`url(#schein-${seg.farbe})`} />
                        <circle cx={cx} cy={cy} r={LED_R} fill={LED_FARBE[seg.farbe] ?? "#fff"} />
                        <title>{`LED ${b.ledKette}${l.index} · ${Math.round(l.mm)} mm\n${seg.schluessel}`}</title>
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
