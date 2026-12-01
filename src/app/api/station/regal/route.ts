import { api } from "@/lib/api";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Bodenkonfiguration (für Regal-Firmware-Tests und den Simulator). */
export const GET = api(async () => {
  const boeden = await prisma.boden.findMany({ orderBy: [{ sektion: "asc" }, { ebene: "asc" }] });
  return {
    boeden: boeden.map((b) => ({ id: b.id, kette: b.ledKette, ledStart: b.ledStart, ledAnzahl: b.ledAnzahl, richtung: b.richtung, laengeMm: b.laengeMm })),
  };
});
