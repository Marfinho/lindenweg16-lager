import { api } from "@/lib/api";
import { inventurListe } from "@/lib/services/uebersicht";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ behaelter: await inventurListe() }));
