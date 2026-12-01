import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ErpClient } from "@/lib/erp/client";
import { Drossel } from "@/lib/erp/drossel";
import { etikettenDaten, etikettenDrucken, neueBehaelter, qrSvg } from "@/lib/services/etiketten";
import { ErpMock } from "../sim/erpMock";
import { artikel, behaelter, boden, leeren } from "./helfer";

beforeEach(leeren);

describe("Etiketten", () => {
  it("fortlaufende IDs ab der höchsten vorhandenen, Lücken übersprungen", async () => {
    await behaelter("L16-B-000041");
    await behaelter("L16-B-000043");
    expect(await neueBehaelter(2)).toEqual(["L16-B-000044", "L16-B-000045"]);
    await behaelter("L16-B-000046"); // von Hand angelegt
    expect(await neueBehaelter(1)).toEqual(["L16-B-000047"]);
  });

  it("mit Artikel: Inhalt mit Menge 0, Etikettendaten mit SKU und Name", async () => {
    await artikel(812, "MFA", { name: "Multifunktionsablage" });
    const [id] = await neueBehaelter(1, { artikelId: 812 });
    expect(await etikettenDaten([id])).toEqual([{ behaelter_id: id, artikel_sku: "MFA", artikel_name: "Multifunktionsablage", zeile2: "" }]);
  });

  it("zeile2 zeigt den Lagerplatz", async () => {
    await boden("A3");
    await behaelter("L16-B-000001", { status: "eingelagert", bodenId: "A3", startMm: 420 });
    expect((await etikettenDaten(["L16-B-000001"]))[0].zeile2).toBe("A3 · 420 mm");
  });

  it("QR enthält nur die ID (SVG)", async () => {
    const svg = await qrSvg("L16-B-000123");
    expect(svg).toMatch(/^<svg/);
  });

  it("Druck: ein Request pro Job, max. 50 Etiketten", async () => {
    const mock = ErpMock.beispiel();
    const client = new ErpClient({ basisUrl: "https://erp.test/lager", benutzer: "lagerhub", passwort: "geheim", fetch: mock.fetch, drossel: new Drossel(0) });
    const ids = await neueBehaelter(120);
    const jobs = await etikettenDrucken(ids, client, "test");
    expect(jobs.map((j) => j.seiten)).toEqual([50, 50, 20]);
    expect(mock.etiketten.map((e) => e.anzahl)).toEqual([50, 50, 20]);
    expect(mock.aufrufe.filter((a) => a.pfad === "/etiketten")).toHaveLength(3);
    expect(await prisma.behaelter.count()).toBe(120);
  });

  it("unbekannte ID wird abgewiesen", async () => {
    await expect(etikettenDaten(["L16-B-999999"])).rejects.toMatchObject({ code: "lager_nicht_gefunden" });
  });
});
