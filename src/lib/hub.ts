import { dbVorbereiten } from "./db";
import { einmal } from "./einmal";
import { ledBus } from "./mqtt/client";
import { jobsStarten } from "./jobs";
import { syncWorker } from "./erp/sync";
import { mdnsStarten } from "./mdns";

/** Startet alle Hintergrunddienste genau einmal pro Prozess. */
export async function hubStarten() {
  const zustand = einmal("hubGestartet", () => ({ gestartet: false }));
  if (zustand.gestartet) return;
  zustand.gestartet = true;
  await dbVorbereiten();
  ledBus().start();
  jobsStarten();
  syncWorker().start();
  mdnsStarten();
  console.log("[hub] gestartet");
}
