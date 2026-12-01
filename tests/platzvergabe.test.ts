import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { platzBestaetigen, platzFreigeben, platzSuchen, reservierungenAblaufen } from "@/lib/services/platzvergabe";
import { artikel, behaelter, boden, leeren } from "./helfer";

beforeEach(leeren);

describe("Platzvergabe mit DB", () => {
  it("reserviert, und die Reservierung blockiert den Platz für den nächsten", async () => {
    await boden("A1");
    await behaelter("L16-B-000001");
    await behaelter("L16-B-000002");
    const t0 = new Date("2026-12-01T10:00:00Z");
    const r1 = await platzSuchen("L16-B-000001", prisma, t0);
    expect(r1).toMatchObject({ art: "platz", startMm: 0 });
    const r2 = await platzSuchen("L16-B-000002", prisma, t0);
    expect(r2).toMatchObject({ art: "platz", startMm: 210 });
  });

  it("Reservierung verfällt nach 2 min", async () => {
    await boden("A1", { laengeMm: 300 });
    await behaelter("L16-B-000001");
    await behaelter("L16-B-000002");
    const t0 = new Date("2026-12-01T10:00:00Z");
    await platzSuchen("L16-B-000001", prisma, t0);
    expect((await platzSuchen("L16-B-000002", prisma, t0)).art).not.toBe("platz");
    const t1 = new Date(t0.getTime() + 121_000);
    expect(await reservierungenAblaufen(prisma, t1)).toEqual(["L16-B-000001"]);
    expect((await platzSuchen("L16-B-000002", prisma, t1)).art).toBe("platz");
    expect((await prisma.behaelter.findUnique({ where: { id: "L16-B-000001" } }))!.status).toBe("neu");
  });

  it("bestätigen lagert ein und merkt Artikel für den Push vor", async () => {
    await boden("A1");
    await artikel(812, "MFA");
    await behaelter("L16-B-000001", { inhalt: { create: { artikelId: 812, menge: 5 } } });
    const t0 = new Date();
    await platzSuchen("L16-B-000001", prisma, t0);
    const b = await platzBestaetigen("L16-B-000001", prisma, t0);
    expect(b).toMatchObject({ status: "eingelagert", bodenId: "A1", startMm: 0, reserviertBis: null });
    expect(await prisma.ortGeaendert.findUnique({ where: { artikelId: 812 } })).not.toBeNull();
  });

  it("bestätigen ohne gültige Reservierung schlägt fehl", async () => {
    await boden("A1");
    await behaelter("L16-B-000001");
    await expect(platzBestaetigen("L16-B-000001")).rejects.toMatchObject({ code: "reservierung_abgelaufen" });
  });

  it("freigeben setzt den Status zurück", async () => {
    await boden("A1");
    await behaelter("L16-B-000001");
    await platzSuchen("L16-B-000001");
    const b = await platzFreigeben("L16-B-000001");
    expect(b).toMatchObject({ status: "neu", reserviertBodenId: null });
  });

  it("Zone des Artikels entscheidet bei Gleichstand", async () => {
    await boden("A1");
    await boden("A2", { zone: "Filament" });
    await artikel(1, "PLA", { zone: "Filament" });
    await behaelter("L16-B-000001", { inhalt: { create: { artikelId: 1, menge: 1 } } });
    expect(await platzSuchen("L16-B-000001")).toMatchObject({ art: "platz", boden: { id: "A2" } });
  });

  it("umlagern: eigener alter Platz zählt als frei", async () => {
    await boden("A1", { laengeMm: 200 });
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A1", startMm: 0 });
    expect(await platzSuchen("L16-B-000001")).toMatchObject({ art: "platz", boden: { id: "A1" }, startMm: 0 });
  });
});
