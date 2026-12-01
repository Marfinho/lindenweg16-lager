"use client";

import { useCallback, useEffect, useState } from "react";
import { holen } from "@/components/holen";
import { Meldung } from "@/components/Meldung";
import { MengeFeld } from "@/components/MengeFeld";
import { useLive } from "@/components/useLive";

interface Schritt {
  id: number;
  status: string;
  behaelterId: string | null;
  platz: string | null;
  bodenId: string | null;
  sku: string;
  bezeichnung: string;
  mengeSoll: number;
  mengeIst: number | null;
  quelle: string | null;
}

interface Liste {
  id: number;
  typ: string;
  status: string;
  bestellungen: { order_id: number; nummer: string; kunde: string }[];
  aktiverSchrittId: number | null;
  statusAusstehend: string | null;
  ergebnisGesendet: string | null;
  schritte: Schritt[];
  positionen: { id: number; sku: string; bezeichnung: string; mengeSoll: number; mengeIst: number }[];
  fortschritt: { soll: number; ist: number; schritteErledigt: number; schritteGesamt: number };
  packliste: { orderId: number; nummer: string; kunde: string; zeilen: { sku: string; bezeichnung: string; aus: string; soll: number; ist: number }[] }[];
  hinweis?: string | null;
}

export function PickFuehrung({ id }: { id: number }) {
  const [l, setL] = useState<Liste | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [meldung, setMeldung] = useState<{ text: string; art: "info" | "ok" | "warnung" | "fehler" } | null>(null);
  const [menge, setMenge] = useState(0);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  const neuLaden = useCallback(() => holen<Liste>(`/api/ui/picken/${id}`).then(setL).catch(() => {}), [id]);
  useLive({
    pick: (pid) => pid === id && neuLaden(),
    hinweis: (h) => setMeldung({ text: h.text, art: h.art as "info" }),
  });

  // Beim Öffnen: genau diese Liste aus dem ERP holen (ETag)
  useEffect(() => {
    setLaedt(true);
    holen<Liste>(`/api/ui/picken/${id}/laden`, { daten: {} })
      .then((x) => {
        setL(x);
        if (x.hinweis) setMeldung({ text: x.hinweis, art: "warnung" });
      })
      .catch((e) => setMeldung({ text: (e as Error).message, art: "fehler" }))
      .finally(() => setLaedt(false));
  }, [id]);

  const aktiv = l?.schritte.find((s) => s.id === l.aktiverSchrittId) ?? null;
  useEffect(() => {
    if (aktiv) setMenge(aktiv.mengeSoll);
  }, [aktiv?.id, aktiv?.mengeSoll]); // eslint-disable-line react-hooks/exhaustive-deps

  async function aktion(url: string, daten: unknown = {}) {
    setBeschaeftigt(true);
    try {
      setL(await holen<Liste>(url, { daten }));
      setMeldung(null);
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    }
    setBeschaeftigt(false);
  }

  if (laedt && !l) return <p className="text-stone-500">Hole Pickliste aus dem ERP … (bis zu 10 s)</p>;
  if (!l) return <Meldung text={meldung?.text ?? "Pickliste nicht gefunden"} art="fehler" />;

  const fertig = l.status === "fertig" || l.status === "fehlmenge";
  const pct = (l.fortschritt.schritteErledigt / Math.max(1, l.fortschritt.schritteGesamt)) * 100;

  return (
    <>
      <div className="flex items-baseline gap-2 text-sm text-stone-500">
        <span>{l.bestellungen.map((b) => `${b.nummer} ${b.kunde}`).join(" · ")}</span>
        {l.typ === "sammel" && <span className="rounded bg-stone-200 px-1.5 dark:bg-stone-800">Sammel</span>}
      </div>
      <Meldung text={meldung?.text ?? null} art={meldung?.art} />

      {l.status === "offen" && (
        <div className="karte flex flex-col gap-3">
          <ul className="text-sm">
            {l.positionen.map((p) => (
              <li key={p.id} className="flex gap-2">
                <span className="font-mono">{p.mengeSoll} × {p.sku}</span>
                <span className="truncate text-stone-500">{p.bezeichnung}</span>
              </li>
            ))}
          </ul>
          <button className="knopf" disabled={beschaeftigt} onClick={() => aktion(`/api/ui/picken/${id}/start`)}>Picken starten</button>
        </div>
      )}

      {l.status === "storniert" && <Meldung art="fehler" text="Diese Pickliste wurde im ERP storniert." />}

      {l.status === "in_arbeit" && (
        <>
          <div className="h-2 overflow-hidden rounded bg-stone-200 dark:bg-stone-800">
            <div className="h-full bg-lw-blau transition-all" style={{ width: `${pct}%` }} />
          </div>
          {aktiv ? (
            <div className="karte flex flex-col gap-3 border-lw-blau">
              <div className="text-4xl font-bold leading-tight">{aktiv.platz ?? "?"}</div>
              <div className="font-mono text-stone-500">Karton {aktiv.behaelterId}</div>
              <div className="text-3xl font-semibold">
                {aktiv.mengeSoll} × {aktiv.sku}
              </div>
              <div className="text-stone-500">{aktiv.bezeichnung}</div>
              <p className="text-sm text-stone-500">LED blinkt blau. Mit Waage: Karton auf die Station, sie zählt mit. Ohne Waage: hier bestätigen.</p>
              <MengeFeld key={aktiv.id} wert={aktiv.mengeSoll} onWert={setMenge} />
              <button className="knopf-gruen text-lg" disabled={beschaeftigt} onClick={() => aktion(`/api/ui/picken/schritt/${aktiv.id}`, { mengeIst: menge })}>
                {menge} entnommen
              </button>
              <button className="knopf-leise" disabled={beschaeftigt} onClick={() => aktion(`/api/ui/picken/schritt/${aktiv.id}`, { mengeIst: 0 })}>
                Leer / nicht gefunden
              </button>
            </div>
          ) : (
            <p className="text-stone-500">Schließe ab …</p>
          )}
          <SchrittListe schritte={l.schritte} aktivId={l.aktiverSchrittId} />
          <div className="flex gap-2">
            <button className="knopf-leise flex-1" disabled={beschaeftigt} onClick={() => aktion(`/api/ui/picken/${id}/neu-planen`)}>Neu planen</button>
            <button className="knopf-leise flex-1 text-lw-rot" disabled={beschaeftigt} onClick={() => confirm("Picken abbrechen? Bereits Gebuchtes bleibt gebucht.") && aktion(`/api/ui/picken/${id}/abbrechen`)}>
              Abbrechen
            </button>
          </div>
        </>
      )}

      {fertig && (
        <>
          <Meldung
            art={l.status === "fertig" ? "ok" : "warnung"}
            text={`${l.status === "fertig" ? "Fertig" : "Fehlmenge"}: ${l.fortschritt.ist} von ${l.fortschritt.soll} Teilen. ${l.ergebnisGesendet ? "Ans ERP gemeldet." : "Wird in Kürze ans ERP gemeldet."}`}
          />
          <h2 className="font-semibold">Packliste</h2>
          {l.packliste.map((b) => (
            <div key={b.orderId} className="karte flex flex-col gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-semibold">Bestellung {b.nummer}</span>
                <span className="text-sm text-stone-500">{b.kunde}</span>
              </div>
              {b.zeilen.map((z, i) => (
                <div key={i} className={`flex gap-2 ${z.ist < z.soll ? "text-lw-rot" : ""}`}>
                  <span className="w-14 shrink-0 font-semibold">{z.ist}/{z.soll}</span>
                  <span className="font-mono">{z.sku}</span>
                  <span className="truncate text-sm text-stone-500">{z.bezeichnung} · {z.aus}</span>
                </div>
              ))}
            </div>
          ))}
          <SchrittListe schritte={l.schritte} aktivId={null} />
        </>
      )}
    </>
  );
}

function SchrittListe({ schritte, aktivId }: { schritte: Schritt[]; aktivId: number | null }) {
  return (
    <ul className="karte flex flex-col divide-y divide-stone-200 p-0 dark:divide-stone-800">
      {schritte.map((s) => (
        <li key={s.id} className={`flex items-baseline gap-2 px-3 py-2 text-sm ${s.id === aktivId ? "bg-lw-blau/10 font-semibold" : s.status === "offen" ? "" : "text-stone-500"}`}>
          <span className="w-24 shrink-0">{s.platz ?? "kein Bestand"}</span>
          <span className="truncate">{s.mengeSoll} × {s.sku}</span>
          <span className="ml-auto shrink-0">
            {s.status === "erledigt" ? `✓ ${s.mengeIst}${s.quelle === "station" ? " ⚖" : ""}` : s.status === "fehlmenge" ? "✗ fehlt" : s.id === aktivId ? "jetzt" : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
