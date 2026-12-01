"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { holen } from "@/components/holen";

interface Liste {
  id: number;
  typ: string;
  status: string;
  bestellungen: { order_id: number; nummer: string; kunde: string }[];
  positionen: number;
  teile: number;
  erstellt: string;
  ergebnisGesendet: string | null;
}

const STATUS: Record<string, string> = { offen: "offen", in_arbeit: "läuft", fertig: "fertig", fehlmenge: "Fehlmenge", storniert: "storniert" };

export function PickListen() {
  const router = useRouter();
  const [listen, setListen] = useState<Liste[]>([]);
  const [nr, setNr] = useState("");
  useEffect(() => {
    holen<{ picklisten: Liste[] }>("/api/ui/picken").then((r) => setListen(r.picklisten)).catch(() => {});
  }, []);
  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (nr) router.push(`/picken/${nr}`);
        }}
      >
        <input className="eingabe" inputMode="numeric" placeholder="Picklisten-Nr." value={nr} onChange={(e) => setNr(e.target.value.replace(/\D/g, ""))} />
        <button className="knopf">Öffnen</button>
      </form>
      <p className="text-sm text-stone-500">Normalerweise öffnest du die Liste über „Im Lager picken“ im ERP.</p>
      <ul className="flex flex-col gap-2">
        {listen.map((l) => (
          <li key={l.id}>
            <Link href={`/picken/${l.id}`} className="karte flex items-baseline gap-3 p-3">
              <span className="font-mono font-semibold">#{l.id}</span>
              <span className="truncate text-sm">
                {l.bestellungen.map((b) => b.nummer).join(", ")} · {l.teile} Teile
                {l.typ === "sammel" && " · Sammel"}
              </span>
              <span className="ml-auto text-sm text-stone-500">{STATUS[l.status] ?? l.status}</span>
            </Link>
          </li>
        ))}
        {listen.length === 0 && <li className="text-sm text-stone-500">Keine Picklisten im Hub.</li>}
      </ul>
    </>
  );
}
