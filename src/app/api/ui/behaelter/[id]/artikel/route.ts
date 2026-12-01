import { z } from "zod";
import { api, body, type Params } from "@/lib/api";
import { artikelEntfernen, artikelZuordnen, behaelterJson, behaelterLaden } from "@/lib/services/lager";
import { liveBus } from "@/lib/station/liveBus";

export const POST = api(async (req, { params }: Params<{ id: string }>) => {
  const id = (await params).id;
  const { artikelId } = await body(req, z.object({ artikelId: z.number().int() }));
  await artikelZuordnen(id, artikelId);
  liveBus().behaelter(id);
  return behaelterJson((await behaelterLaden(id))!);
});

export const DELETE = api(async (req, { params }: Params<{ id: string }>) => {
  const id = (await params).id;
  await artikelEntfernen(id, Number(new URL(req.url).searchParams.get("artikelId")));
  liveBus().behaelter(id);
  return behaelterJson((await behaelterLaden(id))!);
});
