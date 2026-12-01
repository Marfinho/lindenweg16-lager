import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ typen: await prisma.behaelterTyp.findMany({ orderBy: { name: "asc" } }) }));

const Typ = z.object({
  id: z.number().int().optional(),
  name: z.string().min(1).max(40),
  breiteMm: z.number().int().positive(),
  hoeheMm: z.number().int().positive(),
  tiefeMm: z.number().int().positive(),
  drehbar: z.boolean(),
});

export const POST = api(async (req) => {
  const { id, ...t } = await body(req, Typ);
  return id ? prisma.behaelterTyp.update({ where: { id }, data: t }) : prisma.behaelterTyp.create({ data: t });
});
