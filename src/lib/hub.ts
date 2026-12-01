import { dbVorbereiten } from "./db";
import { einmal } from "./einmal";
import { ledBus } from "./mqtt/client";
import { jobsStarten } from "./jobs";

/** Startet alle Hintergrunddienste genau einmal pro Prozess. */
export async function hubStarten() {
  const zustand = einmal("hubGestartet", () => ({ gestartet: false }));
  if (zustand.gestartet) return;
  zustand.gestartet = true;
  await dbVorbereiten();
  ledBus().start();
  jobsStarten();
  console.log("[hub] gestartet");
}
