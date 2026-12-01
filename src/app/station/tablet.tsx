"use client";

import { useCallback, useEffect, useState } from "react";
import { ArtikelWahl } from "@/components/ArtikelWahl";
import { holen } from "@/components/holen";
import { MengeFeld } from "@/components/MengeFeld";
import type { BehaelterDaten } from "@/components/typen";
import { useLive } from "@/components/useLive";

interface StationInfo extends BehaelterDaten {
  bekannt: boolean;
  wiegbar?: boolean;
  pick?: { schrittId: number; picklisteId: number; artikelId: number; sku: string; mengeSoll: number; mengeVorher: number; stueckgewichtG: number | null } | null;
  anzeige: string[];
}

interface AktiverPick {
  id: number;
  typ: string;
  fortschritt: { soll: number; ist: number; schritteErledigt: number; schritteGesamt: number };
  schritte: { id: number; status: string; behaelterId: string | null; platz: string | null; sku: string; mengeSoll: number; mengeIst: number | null }[];
  aktiverSchrittId: number | null;
}

/** Zustände der Firmware, für die Anweisung im Klartext. */
const ZUSTAND_TEXT: Record<string, string> = {
  BEREIT: "Behälter scannen",
  SCAN: "Behälter scannen",
  TARA: "Leeren Behälter auflegen, OK = Tara",
  REFERENZ: "Referenzmenge auflegen",
  WIEGEN: "Wiegen …",
  ZAEHLEN: "Zählen …",
  PICK: "Teile entnehmen",
  PLATZ: "Platz anzeigen",
  EINLAGERN: "Karton ins Regal stellen",
  FEHLER: "Fehler an der Station",
};

export function StationTablet() {
  const [info, setInfo] = useState<StationInfo | null>(null);
  const [pick, setPick] = useState<AktiverPick | null>(null);
  const [modal, setModal] = useState<"artikel" | "menge" | "pick" | null>(null);
  const [menge, setMenge] = useState(0);
  const [hinweis, setHinweis] = useState<string | null>(null);

  const ladePick = useCallback(() => holen<{ liste: AktiverPick | null }>("/api/ui/picken/aktiv").then((r) => setPick(r.liste)).catch(() => {}), []);
  const ladeInfo = useCallback((id: string | null) => {
    if (!id) return setInfo(null);
    holen<StationInfo>(`/api/station/behaelter/${id}`).then(setInfo).catch(() => setInfo(null));
  }, []);

  const { live, geraete, verbunden } = useLive({
    pick: () => ladePick(),
    behaelter: (id) => {
      if (id === live?.behaelterId || id === info?.id) ladeInfo(id);
    },
    hinweis: (h) => {
      setHinweis(h.text);
      setTimeout(() => setHinweis(null), 5000);
    },
  });

  // Die Ansicht folgt der Station: neuer Behälter gescannt → Daten laden
  useEffect(() => {
    ladeInfo(live?.behaelterId ?? null);
  }, [live?.behaelterId, ladeInfo]);

  useEffect(() => {
    ladePick();
  }, [ladePick]);

  // Bildschirm wach halten
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const holenLock = async () => {
      try {
        lock = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") ?? null;
      } catch {}
    };
    holenLock();
    const sichtbar = () => document.visibilityState === "visible" && holenLock();
    document.addEventListener("visibilitychange", sichtbar);
    return () => {
      document.removeEventListener("visibilitychange", sichtbar);
      lock?.release().catch(() => {});
    };
  }, []);

  const befehl = (b: "ok" | "abbruch" | "tara") => holen("/api/station/befehl", { daten: { befehl: b } }).catch(() => {});

  const eins = info?.inhalt.length === 1 ? info.inhalt[0] : null;
  const netto = live && info?.taraG != null ? live.gewichtG - info.taraG : null;
  const liveZahl = netto != null && eins?.stueckgewichtG ? netto / eins.stueckgewichtG : null;
  const entnommen = info?.pick && liveZahl != null ? info.pick.mengeVorher - Math.round(liveZahl) : null;

  let anweisung = live ? (ZUSTAND_TEXT[live.zustand] ?? live.zustand) : "Station nicht verbunden";
  if (info?.pick) anweisung = `${info.pick.mengeSoll} × ${info.pick.sku} entnehmen`;
  else if (info?.reservierung) anweisung = `Karton auf ${info.reservierung.text} stellen`;
  else if (info && !info.bekannt) anweisung = "Neuer Behälter: leer auflegen, OK = Tara";

  async function zuordnen(artikelId: number) {
    if (!info) return;
    await holen(`/api/ui/behaelter/${info.id}/artikel`, { daten: { artikelId } });
    setModal(null);
    ladeInfo(info.id);
  }
  async function mengeKorrigieren() {
    if (!info || !eins) return;
    await holen(`/api/ui/behaelter/${info.id}/menge`, { daten: { artikelId: eins.artikelId, menge, art: "korrektur" } });
    setModal(null);
    ladeInfo(info.id);
  }
  async function pickBestaetigen() {
    if (!info?.pick) return;
    await holen(`/api/ui/picken/schritt/${info.pick.schrittId}`, { daten: { mengeIst: menge } });
    setModal(null);
    ladeInfo(info.id);
    ladePick();
  }

  return (
    <div className="flex h-dvh flex-col gap-3 overflow-hidden bg-stone-950 p-4 text-stone-100">
      <div className="flex items-center gap-3 text-sm text-stone-400">
        <span className="font-semibold text-stone-200">Station</span>
        <Punkt an={verbunden} text="Hub" />
        <Punkt an={geraete?.station === "online"} text="Waage" />
        <Punkt an={geraete?.regal === "online"} text="Regal" />
        <Punkt an={!!geraete?.mqttVerbunden} text="MQTT" />
        {live && <span className="ml-auto font-mono">{live.zustand}</span>}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[3fr_2fr] gap-4">
        <section className="flex min-h-0 flex-col gap-3">
          <div className="rounded-2xl bg-stone-900 p-5">
            <div className="text-lg text-stone-400">{info?.id ?? "kein Behälter"}{info?.platz ? ` · ${info.platz.text}` : ""}</div>
            <div className="mt-1 text-4xl font-bold leading-tight lg:text-5xl">{anweisung}</div>
            {hinweis && <div className="mt-2 text-xl text-amber-300">{hinweis}</div>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-stone-900 p-5">
              <div className="text-sm text-stone-400">Gewicht {live?.stabil ? "· stabil" : ""}</div>
              <div className={`font-mono text-5xl font-bold tabular-nums ${live?.stabil ? "text-stone-100" : "text-stone-400"}`}>
                {live ? live.gewichtG.toFixed(1) : "–"}
                <span className="text-2xl"> g</span>
              </div>
            </div>
            <div className="rounded-2xl bg-stone-900 p-5">
              <div className="text-sm text-stone-400">{info?.pick ? "Entnommen" : "Zählung"}</div>
              <div className="font-mono text-5xl font-bold tabular-nums">
                {info?.pick ? (
                  <span className={entnommen === info.pick.mengeSoll ? "text-green-400" : ""}>
                    {entnommen ?? "–"} / {info.pick.mengeSoll}
                  </span>
                ) : liveZahl != null ? (
                  <>
                    {Math.round(liveZahl)}
                    <span className="text-2xl"> Stk</span>
                  </>
                ) : (
                  "–"
                )}
              </div>
              {liveZahl != null && Math.abs(liveZahl - Math.round(liveZahl)) >= 0.3 && <div className="text-amber-300">unsicher – nachzählen</div>}
            </div>
          </div>

          {info && (
            <div className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-stone-900 p-4 text-xl">
              {info.inhalt.length === 0 && <span className="text-stone-400">Kein Artikel zugeordnet</span>}
              {info.inhalt.map((i) => (
                <div key={i.artikelId} className="flex gap-3">
                  <span className="font-mono font-semibold">{i.sku}</span>
                  <span className="truncate text-stone-400">{i.name}</span>
                  <span className="ml-auto">{i.menge} Stk</span>
                </div>
              ))}
              {info.inhalt.length > 1 && <div className="mt-2 text-amber-300">Mischbehälter: manuell zählen</div>}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <button className="rounded-2xl bg-green-700 py-5 text-3xl font-bold active:bg-green-800" onClick={() => befehl("ok")}>OK</button>
            <button className="rounded-2xl bg-red-800 py-5 text-3xl font-bold active:bg-red-900" onClick={() => befehl("abbruch")}>Abbruch</button>
            <button className="rounded-2xl bg-stone-700 py-5 text-3xl font-bold active:bg-stone-800" onClick={() => befehl("tara")}>Tara</button>
          </div>
          {info?.bekannt && (
            <div className="grid grid-cols-3 gap-3">
              <button className="rounded-xl bg-stone-800 py-3 text-lg" onClick={() => setModal("artikel")}>Artikel zuordnen</button>
              <button className="rounded-xl bg-stone-800 py-3 text-lg disabled:opacity-40" disabled={!eins} onClick={() => { setMenge(eins?.menge ?? 0); setModal("menge"); }}>Menge korrigieren</button>
              <button className="rounded-xl bg-stone-800 py-3 text-lg disabled:opacity-40" disabled={!info.pick} onClick={() => { setMenge(info.pick?.mengeSoll ?? 0); setModal("pick"); }}>Pick bestätigen</button>
            </div>
          )}
        </section>

        <aside className="flex min-h-0 flex-col gap-2 rounded-2xl bg-stone-900 p-4">
          {pick ? (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-semibold">Pickliste {pick.id}</span>
                <span className="ml-auto text-stone-400">
                  {pick.fortschritt.schritteErledigt}/{pick.fortschritt.schritteGesamt}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-stone-800">
                <div className="h-full bg-blue-500" style={{ width: `${(pick.fortschritt.schritteErledigt / Math.max(1, pick.fortschritt.schritteGesamt)) * 100}%` }} />
              </div>
              <ul className="min-h-0 flex-1 overflow-hidden text-lg">
                {pick.schritte.map((s) => (
                  <li key={s.id} className={`flex gap-2 py-1 ${s.id === pick.aktiverSchrittId ? "font-bold text-blue-300" : s.status === "offen" ? "" : "text-stone-500"}`}>
                    <span className="w-24 shrink-0">{s.platz ?? "fehlt"}</span>
                    <span className="truncate">{s.mengeSoll} × {s.sku}</span>
                    <span className="ml-auto">{s.status === "erledigt" ? `✓ ${s.mengeIst}` : s.status === "fehlmenge" ? "✗" : ""}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <span className="text-stone-400">Keine Pickliste aktiv</span>
          )}
        </aside>
      </div>

      {modal && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70 p-6" onClick={() => setModal(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-stone-100 p-5 text-stone-900" onClick={(e) => e.stopPropagation()}>
            {modal === "artikel" && <ArtikelWahl onWahl={(a) => zuordnen(a.id)} />}
            {(modal === "menge" || modal === "pick") && (
              <div className="flex flex-col gap-3">
                <h3 className="text-xl font-semibold">{modal === "pick" ? "Entnommene Menge" : `Bestand ${eins?.sku}`}</h3>
                <MengeFeld wert={menge} onWert={setMenge} />
                <button className="knopf" onClick={modal === "pick" ? pickBestaetigen : mengeKorrigieren}>Buchen</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Punkt({ an, text }: { an: boolean; text: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`h-2 w-2 rounded-full ${an ? "bg-green-500" : "bg-red-500"}`} />
      {text}
    </span>
  );
}
