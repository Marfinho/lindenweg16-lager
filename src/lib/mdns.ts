import { networkInterfaces } from "node:os";
import { einmal } from "./einmal";

/**
 * Optionaler mDNS-Responder für "lager.local" (MDNS_HOSTNAME). Antwortet mit MDNS_IP
 * oder der ersten IPv4-Adresse. Braucht Host-Netzwerk im Container (docker-compose.mdns.yml).
 */
export function mdnsStarten() {
  const name = process.env.MDNS_HOSTNAME;
  if (!name) return;
  einmal("mdns", () => {
    const ip = process.env.MDNS_IP || ersteIPv4();
    if (!ip) {
      console.warn("[mdns] keine IPv4-Adresse gefunden, MDNS_IP setzen");
      return null;
    }
    // dynamisch, damit das Paket nur bei Bedarf geladen wird
    import("multicast-dns")
      .then(({ default: mdns }) => {
        const m = mdns({ reuseAddr: true });
        m.on("query", (q) => {
          for (const f of q.questions) {
            if (f.name.toLowerCase() === name.toLowerCase() && (f.type === "A" || (f.type as string) === "ANY")) {
              m.respond({ answers: [{ name, type: "A", ttl: 120, data: ip }] });
            }
          }
        });
        m.on("error", (e) => console.warn("[mdns]", e.message));
        console.log(`[mdns] ${name} → ${ip}`);
      })
      .catch((e) => console.warn("[mdns]", e));
    return true;
  });
}

function ersteIPv4(): string | null {
  for (const liste of Object.values(networkInterfaces())) {
    for (const a of liste ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return null;
}
