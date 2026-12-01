import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { prisma } from "@/lib/db";

/** Lokale Zone eines Artikels (für die Platzvergabe). */
export const PATCH = api(async (req, { params }: Params<{ id: string }>) => {
  const { zone } = await body(req, z.object({ zone: z.string().max(40).nullable() }));
  return prisma.artikel.update({ where: { id: Number((await params).id) }, data: { zone: zone || null } });
});
