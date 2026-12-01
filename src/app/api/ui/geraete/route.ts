import { api } from "@/lib/api";
import { ledBus } from "@/lib/mqtt/client";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ ...ledBus().status, leds: ledBus().zustand.liste() }));
