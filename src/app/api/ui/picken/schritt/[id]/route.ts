import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { schrittBestaetigen } from "@/lib/services/picken";

/** Ohne Waage: entnommene Menge am Handy bestätigen. */
export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const { mengeIst } = await body(req, z.object({ mengeIst: z.number().int().min(0) }));
  return schrittBestaetigen(Number((await params).id), mengeIst, "ui");
});
