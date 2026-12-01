import { describe, expect, it } from "vitest";
import { mengeAusGewicht, stueckgewichtAusReferenz } from "@/lib/domain/menge";

describe("Mengenberechnung", () => {
  it("rundet eindeutige Werte", () => {
    expect(mengeAusGewicht(100 + 12.1 * 10, 100, 12.1)).toMatchObject({ ok: true, menge: 10 });
    expect(mengeAusGewicht(100 + 12 * 10.2, 100, 12)).toMatchObject({ ok: true, menge: 10 });
    expect(mengeAusGewicht(100 + 12 * 9.75, 100, 12)).toMatchObject({ ok: true, menge: 10 });
  });
  it("Rest 0,3 bis 0,7: nachzählen", () => {
    expect(mengeAusGewicht(100 + 12 * 10.3, 100, 12)).toMatchObject({ ok: false, nachzaehlen: true });
    expect(mengeAusGewicht(100 + 12 * 10.5, 100, 12)).toMatchObject({ ok: false, nachzaehlen: true });
    expect(mengeAusGewicht(100 + 12 * 10.7, 100, 12)).toMatchObject({ ok: false, nachzaehlen: true });
    expect(mengeAusGewicht(100 + 12 * 10.71, 100, 12)).toMatchObject({ ok: true, menge: 11 });
  });
  it("leer und knapp unter Tara ist 0", () => {
    expect(mengeAusGewicht(100, 100, 12)).toMatchObject({ ok: true, menge: 0 });
    expect(mengeAusGewicht(98, 100, 12)).toMatchObject({ ok: true, menge: 0 });
  });
  it("deutlich unter Tara: nachzählen", () => {
    expect(mengeAusGewicht(50, 100, 12)).toMatchObject({ ok: false, nachzaehlen: true });
  });
  it("Stückgewicht aus Referenz", () => {
    expect(stueckgewichtAusReferenz(121, 10)).toBeCloseTo(12.1);
    expect(() => stueckgewichtAusReferenz(121, 0)).toThrow();
  });
});
