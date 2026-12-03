import { api } from "@/lib/api";
import { regalBild } from "@/lib/services/uebersicht";
import { ledBus } from "@/lib/mqtt/client";

export const dynamic = "force-dynamic";

/** Regal-Ansicht: Geometrie, Behälter, aktuelle LED-Segmente und Gerätestatus. */
export const GET = api(async () => ({ sektionen: await regalBild(), leds: ledBus().leds(), geraete: { ...ledBus().status } }));
