import { Seite } from "@/components/Kopf";
import { regalBild } from "@/lib/services/uebersicht";
import { Uebersicht } from "./uebersicht";

export const dynamic = "force-dynamic";

export default async function Start() {
  const sektionen = await regalBild();
  return (
    <Seite titel="Übersicht" aktiv="/">
      <Uebersicht sektionen={sektionen} />
    </Seite>
  );
}
