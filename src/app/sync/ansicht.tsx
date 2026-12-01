"use client";

import { useCallback, useEffect, useState } from "react";
import { holen } from "@/components/holen";
import { Meldung } from "@/components/Meldung";

interface Buchung {
  uuid: string;
  zeit: string;
  artikelId: number;
  mengeDelta: number;
  art: string;
  behaelterId: string | null;
  orderId: number | null;
  gesendetAm: string | null;
  fehlerCode: string | null;
  fehlerText: string | null;
}

interface Daten {
  konfiguriert: boolean;
  status: {
    letzterPull: string | null;
    letzterPush: string | null;
    letzterErfolg: string | null;
    letzterFehler: string | null;
    letzterFehlerAm: string | null;
    fehlerZahl: number;
    naechsterVersuch: string | null;
    apiVersion: string | null;
    apiGesperrt: boolean;
    pickFallbackAn: boolean;
  };
  warteschlange: { buchungen: number; fehlerhaft: number; orte: number; picklisten: number; statusOffen: number };
  fehlerhaft: Buchung[];
  letzte: Buchung[];
  protokoll: { zeit: string; was: string; ergebnis: { ok: boolean; info?: string; fehler?: string } }[];
  drossel: { wartezeitMs: number; wartend: number; anfragen: number };
}

const zeit = (iso: string | null) => (iso ? new Date(iso).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "medium" }) : "–");

export function SyncAnsicht() {
  const [d, setD] = useState<Daten | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: "ok" | "fehler" } | null>(null);

  const laden = useCallback(() => holen<Daten>("/api/ui/sync").then(setD).catch(() => {}), []);
  useEffect(() => {
    laden();
    const t = setInterval(laden, 5000);
    return () => clearInterval(t);
  }, [laden]);

  async function jetzt() {
    setLaeuft(true);
    try {
      const r = await holen<{ ergebnisse: { ok: boolean; info?: string; fehler?: string }[] }>("/api/ui/sync/jetzt", { daten: {} });
      const f = r.ergebnisse.find((e) => !e.ok);
      setMeldung(f ? { text: f.fehler ?? "Fehler", art: "fehler" } : { text: r.ergebnisse.map((e) => e.info).join(" · "), art: "ok" });
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    }
    setLaeuft(false);
    laden();
  }

  async function buchung(uuid: string, aktion: "freigeben" | "verwerfen") {
    await holen(`/api/ui/sync/buchung/${uuid}`, { daten: { aktion } });
    laden();
  }

  if (!d) return <p className="text-stone-500">Lade …</p>;
  const s = d.status;
  const backoff = s.naechsterVersuch && new Date(s.naechsterVersuch) > new Date();

  return (
    <>
      {!d.konfiguriert && <Meldung art="fehler" text="ERP_URL, ERP_USER oder ERP_APP_PASSWORD fehlt in der .env." />}
      {s.apiGesperrt && <Meldung art="fehler" text={`ERP meldet API ${s.apiVersion}. Der Hub spricht v1. Sync gestoppt, bitte Hub aktualisieren.`} />}
      <Meldung text={meldung?.text ?? null} art={meldung?.art} />

      <div className="karte grid grid-cols-2 gap-3 text-sm">
        <div><div className="etikett">Letzter Erfolg</div>{zeit(s.letzterErfolg)}</div>
        <div><div className="etikett">Letzter Push</div>{zeit(s.letzterPush)}</div>
        <div><div className="etikett">Letzter Artikel-Abruf</div>{zeit(s.letzterPull)}</div>
        <div><div className="etikett">API</div>{s.apiVersion ?? "–"}</div>
        <div className="col-span-2">
          <div className="etikett">Letzter Fehler</div>
          {s.letzterFehler ? (
            <span className="text-lw-rot">{s.letzterFehler} ({zeit(s.letzterFehlerAm)})</span>
          ) : (
            "–"
          )}
          {backoff && <div className="text-amber-600">Nächster Versuch {zeit(s.naechsterVersuch)} (Versuch {s.fehlerZahl})</div>}
        </div>
      </div>

      <div className="karte flex flex-col gap-2">
        <h2 className="font-semibold">Warteschlange</h2>
        <div className="grid grid-cols-4 gap-2 text-center">
          <Zahl n={d.warteschlange.buchungen} text="Buchungen" />
          <Zahl n={d.warteschlange.orte} text="Lagerorte" />
          <Zahl n={d.warteschlange.picklisten} text="Pick-Ergebnisse" />
          <Zahl n={d.warteschlange.fehlerhaft} text="abgelehnt" rot />
        </div>
        <p className="text-xs text-stone-500">
          Push alle 5 min (30 s nach Pick-Ende), Artikel alle 15 min. Max. 1 Request pro 10 s ans ERP. {d.drossel.anfragen} Requests seit Start.
          {d.drossel.wartend > 0 && ` ${d.drossel.wartend} warten.`}
        </p>
        <button className="knopf" onClick={jetzt} disabled={laeuft || !d.konfiguriert}>
          {laeuft ? "Synchronisiere … (10 s Abstand je Request)" : "Jetzt synchronisieren"}
        </button>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={s.pickFallbackAn}
            onChange={async (e) => {
              await holen("/api/ui/sync/einstellungen", { daten: { pickFallbackAn: e.target.checked } });
              laden();
            }}
          />
          Offene Picklisten alle 15 min abfragen (Fallback)
        </label>
      </div>

      {d.fehlerhaft.length > 0 && (
        <div className="karte flex flex-col gap-2">
          <h2 className="font-semibold text-lw-rot">Vom ERP abgelehnt</h2>
          {d.fehlerhaft.map((b) => (
            <div key={b.uuid} className="flex flex-col gap-1 border-t border-stone-200 pt-2 text-sm dark:border-stone-800">
              <div>
                {zeit(b.zeit)} · Artikel {b.artikelId} · {b.art} {b.mengeDelta > 0 ? "+" : ""}
                {b.mengeDelta} {b.behaelterId && `· ${b.behaelterId}`}
              </div>
              <div className="text-lw-rot">{b.fehlerCode}: {b.fehlerText}</div>
              <div className="flex gap-2">
                <button className="knopf-leise" onClick={() => buchung(b.uuid, "freigeben")}>Erneut senden</button>
                <button className="knopf-leise" onClick={() => confirm("Buchung verwerfen? Sie geht dann nie ans ERP.") && buchung(b.uuid, "verwerfen")}>Verwerfen</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="karte flex flex-col gap-1 text-sm">
        <h2 className="font-semibold">Protokoll</h2>
        {d.protokoll.length === 0 && <span className="text-stone-500">noch nichts</span>}
        {d.protokoll.map((p, i) => (
          <div key={i} className={p.ergebnis.ok ? "" : "text-lw-rot"}>
            {new Date(p.zeit).toLocaleTimeString("de-DE")} · {p.was}: {p.ergebnis.ok ? p.ergebnis.info : p.ergebnis.fehler}
          </div>
        ))}
      </div>

      <div className="karte flex flex-col gap-1 text-sm">
        <h2 className="font-semibold">Letzte Buchungen</h2>
        {d.letzte.map((b) => (
          <div key={b.uuid} className="flex gap-2">
            <span className="text-stone-500">{zeit(b.zeit)}</span>
            <span>{b.art}</span>
            <span>Art. {b.artikelId}</span>
            <span className="font-semibold">{b.mengeDelta > 0 ? "+" : ""}{b.mengeDelta}</span>
            <span className="ml-auto">{b.gesendetAm ? "✓" : b.fehlerCode ? "✗" : "…"}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Zahl({ n, text, rot }: { n: number; text: string; rot?: boolean }) {
  return (
    <div>
      <div className={`text-2xl font-semibold ${rot && n > 0 ? "text-lw-rot" : ""}`}>{n}</div>
      <div className="text-xs text-stone-500">{text}</div>
    </div>
  );
}
