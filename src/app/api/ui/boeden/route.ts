import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const BodenDaten = z.object({
  id: z.string().regex(/^[A-Z][0-9]{1,2}$/, "z. B. A3"),
  sektion: z.string().min(1).max(4),
  ebene: z.number().int().min(1),
  laengeMm: z.number().int().positive(),
  hoeheMm: z.number().int().positive(),
  tiefeMm: z.number().int().positive(),
  zone: z.string().max(40).nullable(),
  ledKette: z.enum(["A", "B"]),
  ledStart: z.number().int().min(0),
  ledAnzahl: z.number().int().positive(),
  offsetMm: z.number().int(),
  richtung: z.union([z.literal(1), z.literal(-1)]),
});

export const GET = api(async () => ({ boeden: await prisma.boden.findMany({ orderBy: [{ sektion: "asc" }, { ebene: "asc" }] }) }));

export const POST = api(async (req) => {
  const b = await body(req, BodenDaten);
  return prisma.boden.upsert({ where: { id: b.id }, create: b, update: b });
});
