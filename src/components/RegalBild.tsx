"use client";

import Link from "next/link";

export interface RegalSektion {
  sektion: string;
  boeden: {
    id: string;
    ebene: number;
    laengeMm: number;
    hoeheMm: number;
    zone: string | null;
    behaelter: { id: string; startMm: number; breiteMm: number; hoeheMm: number; reserviert: boolean; inhalt: { sku: string; menge: number }[] }[];
  }[];
}

/** Maßstäbliches Regalbild: Sektionen nebeneinander, Ebenen von oben nach unten. */
export function RegalBild({ sektionen, hervor }: { sektionen: RegalSektion[]; hervor?: Set<string> }) {
  if (sektionen.length === 0) {
    return (
      <p className="karte text-sm text-stone-500">
        Noch keine Böden. <Link className="underline" href="/boeden">Böden anlegen</Link>
      </p>
    );
  }
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(sektionen.length, 3)}, minmax(0, 1fr))` }}>
      {sektionen.map((s) => (
        <div key={s.sektion} className="flex flex-col gap-1">
          <div className="etikett text-center">Sektion {s.sektion}</div>
          {s.boeden.map((b) => (
            <div key={b.id} className="flex items-end gap-1">
              <span className="w-6 shrink-0 text-right font-mono text-[10px] text-stone-500">{b.id}</span>
              <div className="relative h-9 flex-1 border-b-2 border-stone-400 dark:border-stone-600">
                {b.behaelter.map((x) => {
                  const h = Math.max(30, Math.min(100, (x.hoeheMm / b.hoeheMm) * 100));
                  return (
                    <Link
                      key={`${x.id}${x.reserviert ? "r" : ""}`}
                      href={`/einlagern?behaelter=${x.id}`}
                      title={`${x.id} · ${x.startMm} mm\n${x.inhalt.map((i) => `${i.menge}× ${i.sku}`).join("\n")}`}
                      className={`absolute bottom-0 overflow-hidden rounded-t-sm border text-[8px] leading-tight ${
                        x.reserviert
                          ? "border-dashed border-lw-gruen bg-lw-gruen/20"
                          : hervor?.has(x.id)
                            ? "border-lw-blau bg-lw-blau/70 text-white"
                            : "border-amber-700/50 bg-amber-200/80 text-amber-950 dark:bg-amber-800/60 dark:text-amber-50"
                      }`}
                      style={{ left: `${(x.startMm / b.laengeMm) * 100}%`, width: `${(x.breiteMm / b.laengeMm) * 100}%`, height: `${h}%` }}
                    >
                      <span className="block truncate px-0.5">{x.inhalt[0]?.sku ?? ""}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
