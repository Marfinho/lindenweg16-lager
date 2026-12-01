import { api, type Params } from "@/lib/api";
import { zeigen } from "@/lib/services/uebersicht";

export const POST = api(async (_req, { params }: Params<{ id: string }>) => zeigen({ behaelter: (await params).id }));
