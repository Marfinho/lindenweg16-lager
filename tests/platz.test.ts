import { describe, expect, it } from "vitest";
import { findePlatz, luecken, type BodenGeo } from "@/lib/domain/platz";

const boden = (id: string, over: Partial<BodenGeo> = {}): BodenGeo => ({
  id, sektion: id[0], ebene: Number(id.slice(1)), laengeMm: 800, hoeheMm: 300, tiefeMm: 300, zone: null, ...over,
});
const karton = { breiteMm: 200, hoeheMm: 150, tiefeMm: 250, drehbar: false };

describe("luecken", () => {
  it("leerer Boden ist eine Lücke ohne Nachbarn", () => {
    expect(luecken(800, [])).toEqual([{ startMm: 0, endeMm: 800, linksNachbar: false, rechtsNachbar: false }]);
  });
  it("Lücken zwischen und neben Behältern, Überlappungen zusammengefasst", () => {
    const l = luecken(800, [{ startMm: 100, breiteMm: 100 }, { startMm: 150, breiteMm: 100 }, { startMm: 500, breiteMm: 100 }]);
    expect(l).toEqual([
      { startMm: 0, endeMm: 100, linksNachbar: false, rechtsNachbar: true },
      { startMm: 250, endeMm: 500, linksNachbar: true, rechtsNachbar: true },
      { startMm: 600, endeMm: 800, linksNachbar: true, rechtsNachbar: false },
    ]);
  });
});

describe("findePlatz – Best Fit", () => {
  it("leerer Boden: links bündig", () => {
    const r = findePlatz(karton, [boden("A1")], []);
    expect(r).toMatchObject({ art: "platz", bodenId: "A1", startMm: 0, gedreht: false });
  });

  it("wählt die kleinste passende Lücke", () => {
    const r = findePlatz(karton, [boden("A1"), boden("A2")], [
      { bodenId: "A1", startMm: 0, breiteMm: 400 }, // Lücke 400
      { bodenId: "A2", startMm: 0, breiteMm: 580 }, // Lücke 220
    ]);
    expect(r).toMatchObject({ art: "platz", bodenId: "A2", startMm: 590 });
  });

  it("Abstand 10 mm zum Nachbarn: 209 mm Lücke reicht nicht, 210 mm schon", () => {
    const b = [boden("A1", { laengeMm: 800 })];
    const zuKnapp = findePlatz(karton, b, [{ bodenId: "A1", startMm: 0, breiteMm: 591 }]);
    expect(zuKnapp.art).not.toBe("platz");
    const passt = findePlatz(karton, b, [{ bodenId: "A1", startMm: 0, breiteMm: 590 }]);
    expect(passt).toMatchObject({ art: "platz", startMm: 600 });
  });

  it("Lücke zwischen zwei Behältern braucht beidseitig Abstand", () => {
    const b = [boden("A1")];
    const bel = [{ bodenId: "A1", startMm: 0, breiteMm: 100 }, { bodenId: "A1", startMm: 319, breiteMm: 481 }];
    // Lücke 100..319 = 219 < 200 + 20
    expect(findePlatz(karton, b, bel).art).not.toBe("platz");
    bel[1].startMm = 320;
    expect(findePlatz(karton, b, bel)).toMatchObject({ art: "platz", startMm: 110 });
  });

  it("zu hoch oder zu tief: kein Platz", () => {
    expect(findePlatz({ ...karton, hoeheMm: 400 }, [boden("A1")], [])).toMatchObject({ art: "kein_platz" });
    expect(findePlatz({ ...karton, tiefeMm: 400 }, [boden("A1")], [])).toMatchObject({ art: "kein_platz" });
  });

  it("drehbar: zu tief, aber gedreht passend", () => {
    const lang = { breiteMm: 250, hoeheMm: 150, tiefeMm: 400, drehbar: true };
    expect(findePlatz(lang, [boden("A1")], [])).toMatchObject({ art: "platz", gedreht: true, breiteMm: 400 });
    expect(findePlatz({ ...lang, drehbar: false }, [boden("A1")], []).art).toBe("kein_platz");
  });

  it("drehbar: gedreht ergibt kleinere passende Lücke", () => {
    // ungedreht 280 breit, gedreht 200 breit; Lücke von 215 passt nur gedreht
    const m = { breiteMm: 280, hoeheMm: 100, tiefeMm: 200, drehbar: true };
    const r = findePlatz(m, [boden("A1")], [{ bodenId: "A1", startMm: 0, breiteMm: 585 }]);
    expect(r).toMatchObject({ art: "platz", gedreht: true, startMm: 595 });
  });

  it("Gleichstand: Zone des Artikels vor niedrigerer Ebene", () => {
    const b = [boden("A1"), boden("A2", { zone: "Druck" })];
    expect(findePlatz(karton, b, [], "Druck")).toMatchObject({ bodenId: "A2" });
    expect(findePlatz(karton, b, [], null)).toMatchObject({ bodenId: "A1" });
  });

  it("Gleichstand ohne Zone: niedrigere Ebene", () => {
    expect(findePlatz(karton, [boden("A5"), boden("B2")], [])).toMatchObject({ bodenId: "B2" });
  });

  it("Zusammenschieben, wenn die Summe der Lücken reicht", () => {
    // Lücken 200..400 (braucht 200+20) und 600..800 (braucht 200+10): einzeln zu klein, zusammen 400 mm
    const r = findePlatz(karton, [boden("A1")], [
      { bodenId: "A1", startMm: 0, breiteMm: 200 },
      { bodenId: "A1", startMm: 400, breiteMm: 200 },
    ]);
    expect(r).toMatchObject({ art: "zusammenschieben", bodenId: "A1", freiMm: 400 });
  });

  it("weder Platz noch Zusammenschieben", () => {
    const r = findePlatz(karton, [boden("A1")], [{ bodenId: "A1", startMm: 0, breiteMm: 700 }]);
    expect(r).toMatchObject({ art: "kein_platz" });
  });
});
