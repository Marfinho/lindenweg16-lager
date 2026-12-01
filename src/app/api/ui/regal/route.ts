import { api } from "@/lib/api";
import { regalBild } from "@/lib/services/uebersicht";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ sektionen: await regalBild() }));
