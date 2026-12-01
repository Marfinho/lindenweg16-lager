import { einmal } from "./einmal";
import { prisma } from "./db";
import { reservierungenAblaufen } from "./services/platzvergabe";
import { LED, ledAus } from "./services/leds";

/** Lokale Jobs: Reservierungen ablaufen lassen. Der ERP-Sync läuft im Sync-Worker. */
export function jobsStarten() {
  einmal("jobs", () => {
    const t = setInterval(async () => {
      try {
        for (const id of await reservierungenAblaufen(prisma)) {
          ledAus(LED.platz(id));
          ledAus(LED.zusammen(id));
        }
      } catch (e) {
        console.warn("[jobs] Reservierungen:", e);
      }
    }, 10_000);
    t.unref?.();
    return t;
  });
}
