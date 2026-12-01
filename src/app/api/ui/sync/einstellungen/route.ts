import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";

export const POST = api(async (req) => {
  const p = await body(req, z.object({ pickFallbackAn: z.boolean() }));
  return prisma.syncStatus.upsert({ where: { id: 1 }, create: { id: 1, ...p }, update: p });
});
