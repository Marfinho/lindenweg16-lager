import { api, type Params } from "@/lib/api";
import { stationBehaelter } from "@/lib/services/station";

export const dynamic = "force-dynamic";

export const GET = api(async (_req, { params }: Params<{ id: string }>) => stationBehaelter((await params).id));
