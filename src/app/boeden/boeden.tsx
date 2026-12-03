"use client";

import { useCallback, useEffect, useState } from "react";
import { holen } from "@/components/holen";
import { Meldung } from "@/components/Meldung";
import type { BehaelterTyp } from "@/components/typen";
import { offsetAusMessung } from "@/lib/domain/led";
import { RegalEditor } from "./regalEditor";

interface Boden {
  id: string;
  sektion: string;
  ebene: number;
  laengeMm: number;
  hoeheMm: number;
  tiefeMm: number;
  zone: string | null;
  ledKette: "A" | "B";
  ledStart: number;
  ledAnzahl: number;
  offsetMm: number;
  richtung: 1 | -1;
}

const LEER: Boden = { id: "", sektion: "A", ebene: 1, laengeMm: 790, hoeheMm: 330, tiefeMm: 300, zone: null, ledKette: "A", ledStart: 0, ledAnzahl: 48, offsetMm: 0, richtung: 1 };

export function Boeden() {
  const [boeden, setBoeden] = useState<Boden[]>([]);
  const [edit, setEdit] = useState<Boden | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; art: "ok" | "fehler" } | null>(null);
  const laden = useCallback(() => holen<{ boeden: Boden[] }>("/api/ui/boeden").then((r) => setBoeden(r.boeden)), []);
  useEffect(() => {
    laden();
  }, [laden]);

  async function speichern(b: Boden) {
    try {
      await holen("/api/ui/boeden", { daten: { ...b, zone: b.zone || null } });
      setMeldung({ text: `${b.id} gespeichert`, art: "ok" });
      setEdit(null);
      laden();
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    }
  }

  async function loeschen(id: string) {
    if (!confirm(`Boden ${id} löschen?`)) return;
    try {
      await holen(`/api/ui/boeden/${id}`, { methode: "DELETE" });
      setEdit(null);
      laden();
    } catch (e) {
      setMeldung({ text: (e as Error).message, art: "fehler" });
    }
  }

  return (
    <>
      <Meldung text={meldung?.text ?? null} art={meldung?.art} />
      {edit ? (
        <BodenFormular b={edit} neu={!boeden.some((x) => x.id === edit.id)} onSpeichern={speichern} onAbbruch={() => setEdit(null)} onLoeschen={loeschen} />
      ) : (
        <>
          <RegalEditor onGespeichert={laden} />
          <h2 className="pt-2 font-semibold">Böden und LED-Kalibrierung</h2>
          <ul className="flex flex-col gap-2">
            {boeden.map((b) => (
              <li key={b.id}>
                <button className="karte flex w-full items-baseline gap-3 p-3 text-left" onClick={() => setEdit(b)}>
                  <span className="w-8 font-mono font-semibold">{b.id}</span>
                  <span className="text-sm text-stone-500">
                    {b.laengeMm}×{b.hoeheMm}×{b.tiefeMm} · Kette {b.ledKette} {b.ledStart}
                    {b.richtung === 1 ? "→" : "←"} ({b.ledAnzahl}) · Offset {b.offsetMm}
                    {b.zone ? ` · ${b.zone}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button className="knopf" onClick={() => setEdit({ ...LEER })}>+ Boden</button>
          <Typen />
        </>
      )}
    </>
  );
}

function Zahl({ name, wert, onWert, label }: { name: string; wert: number; onWert: (n: number) => void; label: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="etikett">{label}</span>
      <input name={name} className="eingabe" inputMode="numeric" value={Number.isNaN(wert) ? "" : wert} onChange={(e) => onWert(parseInt(e.target.value, 10))} />
    </label>
  );
}

function BodenFormular({ b: start, neu, onSpeichern, onAbbruch, onLoeschen }: { b: Boden; neu: boolean; onSpeichern: (b: Boden) => void; onAbbruch: () => void; onLoeschen: (id: string) => void }) {
  const [b, setB] = useState(start);
  const [testIndex, setTestIndex] = useState(start.ledStart);
  const [gemessen, setGemessen] = useState<number>(NaN);
  const set = <K extends keyof Boden>(k: K, v: Boden[K]) => setB((x) => ({ ...x, [k]: v }));

  const testen = (index: number) => holen(`/api/ui/boeden/${b.id}/led`, { daten: { index } }).catch(() => {});
  const vorschlagOffset = Number.isNaN(gemessen) ? null : offsetAusMessung(b, testIndex, gemessen);

  return (
    <div className="karte flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1">
          <span className="etikett">ID</span>
          <input
            className="eingabe font-mono"
            value={b.id}
            disabled={!neu}
            onChange={(e) => {
              const id = e.target.value.toUpperCase();
              setB((x) => ({ ...x, id, sektion: id[0] ?? x.sektion, ebene: parseInt(id.slice(1), 10) || x.ebene }));
            }}
            placeholder="A3"
          />
        </label>
        <Zahl name="ebene" label="Ebene (1 = unten)" wert={b.ebene} onWert={(n) => set("ebene", n)} />
        <label className="flex flex-col gap-1">
          <span className="etikett">Zone</span>
          <input className="eingabe" value={b.zone ?? ""} onChange={(e) => set("zone", e.target.value)} placeholder="optional" />
        </label>
        <Zahl name="laengeMm" label="Länge mm" wert={b.laengeMm} onWert={(n) => set("laengeMm", n)} />
        <Zahl name="hoeheMm" label="Höhe mm" wert={b.hoeheMm} onWert={(n) => set("hoeheMm", n)} />
        <Zahl name="tiefeMm" label="Tiefe mm" wert={b.tiefeMm} onWert={(n) => set("tiefeMm", n)} />
        <label className="flex flex-col gap-1">
          <span className="etikett">Kette</span>
          <select className="eingabe" value={b.ledKette} onChange={(e) => set("ledKette", e.target.value as "A" | "B")}>
            <option>A</option>
            <option>B</option>
          </select>
        </label>
        <Zahl name="ledStart" label="LED-Start" wert={b.ledStart} onWert={(n) => set("ledStart", n)} />
        <Zahl name="ledAnzahl" label="LEDs" wert={b.ledAnzahl} onWert={(n) => set("ledAnzahl", n)} />
        <label className="flex flex-col gap-1">
          <span className="etikett">Richtung</span>
          <select className="eingabe" value={b.richtung} onChange={(e) => set("richtung", Number(e.target.value) as 1 | -1)}>
            <option value={1}>+1 (→)</option>
            <option value={-1}>−1 (←)</option>
          </select>
        </label>
        <Zahl name="offsetMm" label="Offset mm" wert={b.offsetMm} onWert={(n) => set("offsetMm", n)} />
      </div>

      {!neu && (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-stone-300 p-3 dark:border-stone-700">
          <h3 className="font-semibold">LED-Kalibrierung</h3>
          <p className="text-sm text-stone-500">
            1. LED testen und prüfen, ob sie auf diesem Boden leuchtet. 2. Abstand der leuchtenden LED zur linken Bodenkante messen. 3. Offset übernehmen.
          </p>
          <div className="flex gap-2">
            <button className="knopf-leise" onClick={() => { setTestIndex((i) => i - 1); testen(testIndex - 1); }}>−1</button>
            <input className="eingabe text-center font-mono" inputMode="numeric" value={testIndex} onChange={(e) => setTestIndex(parseInt(e.target.value, 10) || 0)} aria-label="LED-Index" />
            <button className="knopf-leise" onClick={() => { setTestIndex((i) => i + 1); testen(testIndex + 1); }}>+1</button>
            <button className="knopf" onClick={() => testen(testIndex)}>Testen</button>
          </div>
          <div className="flex items-center gap-2">
            <input className="eingabe" inputMode="numeric" placeholder="gemessen mm ab links" value={Number.isNaN(gemessen) ? "" : gemessen} onChange={(e) => setGemessen(parseInt(e.target.value, 10))} />
            <button className="knopf-leise shrink-0" disabled={vorschlagOffset == null} onClick={() => vorschlagOffset != null && set("offsetMm", vorschlagOffset)}>
              Offset {vorschlagOffset ?? "–"} übernehmen
            </button>
          </div>
          <div className="flex gap-2">
            <button className="knopf-leise flex-1" onClick={() => holen(`/api/ui/boeden/${b.id}/led`, { daten: { boden: true } })}>Ganzen Boden 20 s gelb</button>
            <button className="knopf-leise" onClick={() => holen(`/api/ui/boeden/${b.id}/led`, { daten: { aus: true } })}>Aus</button>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <button className="knopf flex-1" disabled={!/^[A-Z][0-9]{1,2}$/.test(b.id)} onClick={() => onSpeichern(b)}>Speichern</button>
        <button className="knopf-leise" onClick={onAbbruch}>Zurück</button>
        {!neu && <button className="knopf-leise text-lw-rot" onClick={() => onLoeschen(b.id)}>Löschen</button>}
      </div>
    </div>
  );
}

function Typen() {
  const [typen, setTypen] = useState<BehaelterTyp[]>([]);
  const [neu, setNeu] = useState({ name: "", breiteMm: "", hoeheMm: "", tiefeMm: "", drehbar: false });
  const laden = () => holen<{ typen: BehaelterTyp[] }>("/api/ui/typen").then((r) => setTypen(r.typen));
  useEffect(() => {
    laden();
  }, []);
  async function anlegen() {
    await holen("/api/ui/typen", { daten: { name: neu.name, breiteMm: +neu.breiteMm, hoeheMm: +neu.hoeheMm, tiefeMm: +neu.tiefeMm, drehbar: neu.drehbar } });
    setNeu({ name: "", breiteMm: "", hoeheMm: "", tiefeMm: "", drehbar: false });
    laden();
  }
  return (
    <div className="karte flex flex-col gap-2">
      <h3 className="font-semibold">Behältertypen</h3>
      <ul className="text-sm">
        {typen.map((t) => (
          <li key={t.id}>
            {t.name}: {t.breiteMm}×{t.hoeheMm}×{t.tiefeMm} mm{t.drehbar ? ", drehbar" : ""}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-4 gap-2">
        <input className="eingabe col-span-4" placeholder="Name" value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} />
        <input className="eingabe" placeholder="B" inputMode="numeric" value={neu.breiteMm} onChange={(e) => setNeu({ ...neu, breiteMm: e.target.value })} />
        <input className="eingabe" placeholder="H" inputMode="numeric" value={neu.hoeheMm} onChange={(e) => setNeu({ ...neu, hoeheMm: e.target.value })} />
        <input className="eingabe" placeholder="T" inputMode="numeric" value={neu.tiefeMm} onChange={(e) => setNeu({ ...neu, tiefeMm: e.target.value })} />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={neu.drehbar} onChange={(e) => setNeu({ ...neu, drehbar: e.target.checked })} /> drehbar
        </label>
      </div>
      <button className="knopf-leise" disabled={!neu.name || !neu.breiteMm || !neu.hoeheMm || !neu.tiefeMm} onClick={anlegen}>+ Typ</button>
    </div>
  );
}
