"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { holen } from "@/components/holen";
import { RegalLive, type RegalDaten } from "@/components/RegalLive";

interface Treffer {
  artikel: { id: number; sku: string; name: string; menge: number; lagergefuehrt: boolean; orte: { behaelterId: string; platz: string; menge: number }[] }[];
  behaelter: { id: string; status: string; platz: string | null }[];
}

export function Uebersicht({ start }: { start: RegalDaten }) {
  const [q, setQ] = useState("");
  const [t, setT] = useState<Treffer | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setT(null);
      return;
    }
    const ac = new AbortController();
    const h = setTimeout(() => holen<Treffer>(`/api/ui/suche?q=${encodeURIComponent(q)}`, { signal: ac.signal }).then(setT).catch(() => {}), 200);
    return () => {
      clearTimeout(h);
      ac.abort();
    };
  }, [q]);

  const hervor = new Set(t?.artikel.flatMap((a) => a.orte.map((o) => o.behaelterId)) ?? []);
  t?.behaelter.forEach((b) => hervor.add(b.id));

  return (
    <>
      <input className="eingabe" type="search" placeholder="Suche: SKU, Name oder Behälter" value={q} onChange={(e) => setQ(e.target.value)} />
      {t && (
        <div className="karte flex flex-col gap-3">
          {t.artikel.length === 0 && t.behaelter.length === 0 && <p className="text-sm text-stone-500">Nichts gefunden.</p>}
          {t.artikel.map((a) => (
            <div key={a.id} className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <span className="font-mono font-semibold">{a.sku}</span>
                <span className="truncate text-sm text-stone-500">{a.name}</span>
                <span className="ml-auto font-semibold">{a.menge}</span>
              </div>
              {a.orte.length === 0 ? (
                <span className="text-sm text-stone-500">nicht eingelagert</span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {a.orte.map((o) => (
                    <span key={o.behaelterId} className="rounded bg-stone-100 px-2 py-1 text-sm dark:bg-stone-800">
                      {o.platz} · {o.menge}
                    </span>
                  ))}
                  <Link href={`/zeigen?sku=${encodeURIComponent(a.sku)}`} className="text-sm text-lw-blau underline">
                    Zeigen
                  </Link>
                </div>
              )}
            </div>
          ))}
          {t.behaelter.map((b) => (
            <div key={b.id} className="flex items-baseline gap-2 text-sm">
              <Link href={`/einlagern?behaelter=${b.id}`} className="font-mono underline">{b.id}</Link>
              <span className="text-stone-500">{b.platz ?? b.status}</span>
              {b.platz && <Link href={`/zeigen?behaelter=${b.id}`} className="ml-auto text-lw-blau underline">Zeigen</Link>}
            </div>
          ))}
        </div>
      )}
      {start.sektionen.length === 0 ? (
        <p className="karte text-sm text-stone-500">
          Noch kein Regal angelegt. <Link className="underline" href="/boeden">Regal einrichten</Link>
        </p>
      ) : (
        <RegalLive start={start} hervor={hervor} />
      )}
    </>
  );
}
