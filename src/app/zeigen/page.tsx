import Link from "next/link";
import { Seite } from "@/components/Kopf";
import { FachFehler } from "@/lib/fehler";
import { zeigen } from "@/lib/services/uebersicht";

export const dynamic = "force-dynamic";

/** Vom ERP verlinkt: LED blau am Behälter für 60 s, Lagerort als Text. */
export default async function Zeigen({ searchParams }: { searchParams: Promise<{ sku?: string; behaelter?: string }> }) {
  const p = await searchParams;
  let erg: Awaited<ReturnType<typeof zeigen>> | null = null;
  let fehler: string | null = null;
  try {
    erg = await zeigen(p);
  } catch (e) {
    fehler = e instanceof FachFehler ? e.message : "Fehler beim Anzeigen";
  }
  return (
    <Seite titel="Zeigen">
      {fehler && <p className="karte text-lw-rot">{fehler}</p>}
      {erg && (
        <div className="karte flex flex-col gap-4">
          <h2 className="text-lg font-semibold">{erg.titel}</h2>
          {erg.orte.length === 0 ? (
            <p className="text-stone-500">Nicht eingelagert.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {erg.orte.map((o) => (
                <li key={o.behaelterId} className="flex flex-col">
                  <span className="text-4xl font-bold tracking-tight">{o.platz}</span>
                  <span className="text-stone-500">
                    {o.behaelterId} · {o.menge} Stück
                  </span>
                </li>
              ))}
            </ul>
          )}
          {erg.leuchtet && <p className="text-sm text-lw-blau">LED leuchtet blau für 60 s.</p>}
          <Link href="/" className="knopf-leise">Zur Übersicht</Link>
        </div>
      )}
    </Seite>
  );
}
