import { beforeEach, describe, expect, it } from "vitest";
import { GET as behaelterGet } from "@/app/api/station/behaelter/[id]/route";
import { POST as taraPost } from "@/app/api/station/behaelter/[id]/tara/route";
import { POST as wiegungPost } from "@/app/api/station/behaelter/[id]/wiegung/route";
import { POST as livePost } from "@/app/api/station/live/route";
import { liveBus } from "@/lib/station/liveBus";
import { artikel, behaelter, leeren } from "./helfer";

const ID = "L16-B-000123";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) => new Request("http://hub/x", { method: "POST", body: JSON.stringify(body) });

beforeEach(leeren);

describe("Stations-Routen", () => {
  it("GET Behälter antwortet im LAN unter 50 ms", async () => {
    await artikel(812, "MFA");
    await behaelter(ID, { inhalt: { create: { artikelId: 812, menge: 4, stueckgewichtG: 12 } } });
    await behaelterGet(new Request("http://hub/x"), ctx(ID)); // warm
    const t = performance.now();
    const r = await behaelterGet(new Request("http://hub/x"), ctx(ID));
    const dauer = performance.now() - t;
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ bekannt: true, wiegbar: true, inhalt: [{ sku: "MFA", menge: 4 }], pick: null });
    expect(dauer).toBeLessThan(50);
  });

  it("Fehler im API-Format mit Status", async () => {
    const r = await wiegungPost(post({ bruttoG: 1, aktion: "bestand" }), ctx(ID));
    expect(r.status).toBe(404);
    expect(await r.json()).toMatchObject({ code: "lager_nicht_gefunden", data: { status: 404 } });
    const r2 = await taraPost(post({ taraG: "x" }), ctx(ID));
    expect(r2.status).toBe(400);
    expect(await r2.json()).toMatchObject({ code: "lager_ungueltig", data: { felder: ["taraG"] } });
  });

  it("live verteilt den Zustand an den Bus", async () => {
    const empfangen: unknown[] = [];
    liveBus().on("ereignis", (e) => empfangen.push(e));
    const r = await livePost(post({ zustand: "WIEGEN", gewichtG: 512.3, stabil: true, behaelterId: ID }), {});
    expect(r.status).toBe(200);
    expect(empfangen[0]).toMatchObject({ typ: "station", daten: { zustand: "WIEGEN", gewichtG: 512.3, behaelterId: ID } });
    expect(empfangen[1]).toMatchObject({ typ: "behaelter", daten: { behaelterId: ID } });
  });
});
