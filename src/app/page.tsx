import { Seite } from "@/components/Kopf";
import { regalBild } from "@/lib/services/uebersicht";
import { ledBus } from "@/lib/mqtt/client";
import { Uebersicht } from "./uebersicht";

export const dynamic = "force-dynamic";

export default async function Start() {
  const sektionen = await regalBild();
  return (
    <Seite titel="Übersicht" aktiv="/">
      <Uebersicht start={{ sektionen, leds: ledBus().leds(), geraete: { ...ledBus().status } }} />
    </Seite>
  );
}
