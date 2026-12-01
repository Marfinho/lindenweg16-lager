import { api } from "@/lib/api";
import { etikettenDaten, qrSvg } from "@/lib/services/etiketten";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean).slice(0, 200);
  const daten = await etikettenDaten(ids);
  return { etiketten: await Promise.all(daten.map(async (d) => ({ ...d, qr: await qrSvg(d.behaelter_id) }))) };
});
