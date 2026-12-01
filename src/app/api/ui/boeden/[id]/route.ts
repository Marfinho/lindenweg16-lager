import { api, type Params } from "@/lib/api";
import { prisma } from "@/lib/db";
import { FachFehler } from "@/lib/fehler";

export const DELETE = api(async (_req, { params }: Params<{ id: string }>) => {
  const id = (await params).id;
  const belegt = await prisma.behaelter.count({ where: { OR: [{ bodenId: id }, { reserviertBodenId: id }] } });
  if (belegt > 0) throw new FachFehler("lager_ungueltig", `Auf ${id} stehen noch ${belegt} Behälter`, 409);
  await prisma.boden.delete({ where: { id } });
  return { ok: true };
});
