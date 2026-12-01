"use client";

import { useEffect, useState } from "react";
import { holen } from "./holen";

export interface ArtikelKurz {
  id: number;
  sku: string;
  name: string;
  aktiv: boolean;
}

/** Artikelsuche mit Trefferliste; ruft onWahl mit dem gewählten Artikel auf. */
export function ArtikelWahl({ onWahl, start = "" }: { onWahl: (a: ArtikelKurz) => void; start?: string }) {
  const [q, setQ] = useState(start);
  const [treffer, setTreffer] = useState<ArtikelKurz[]>([]);

  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(() => {
      holen<{ artikel: ArtikelKurz[] }>(`/api/ui/artikel?q=${encodeURIComponent(q)}`, { signal: ac.signal })
        .then((r) => setTreffer(r.artikel))
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [q]);

  return (
    <div className="flex flex-col gap-2">
      <input className="eingabe" placeholder="SKU oder Name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="max-h-72 divide-y divide-stone-200 overflow-y-auto rounded-lg border border-stone-200 dark:divide-stone-800 dark:border-stone-800">
        {treffer.map((a) => (
          <li key={a.id}>
            <button className="flex w-full items-baseline gap-2 px-3 py-3 text-left active:bg-stone-100 dark:active:bg-stone-800" onClick={() => onWahl(a)}>
              <span className="font-mono font-semibold">{a.sku}</span>
              <span className="truncate text-stone-600 dark:text-stone-400">{a.name}</span>
              {!a.aktiv && <span className="ml-auto text-xs text-stone-400">inaktiv</span>}
            </button>
          </li>
        ))}
        {treffer.length === 0 && <li className="px-3 py-3 text-sm text-stone-500">Keine Treffer. Artikel kommen per Sync aus dem ERP.</li>}
      </ul>
    </div>
  );
}
