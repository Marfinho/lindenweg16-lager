import { api } from "@/lib/api";
import { suche } from "@/lib/services/uebersicht";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => suche(new URL(req.url).searchParams.get("q") ?? ""));
