import { describe, expect, it } from "vitest";
import { ledFuerBehaelter, offsetAusMessung, bodenBereich } from "@/lib/domain/led";

const vor = { ledKette: "A", ledStart: 0, ledAnzahl: 48, offsetMm: 0, richtung: 1 };
const rueck = { ledKette: "B", ledStart: 95, ledAnzahl: 48, offsetMm: 0, richtung: -1 };

describe("LED-Mapping richtung +1", () => {
  it("Behälter am Anfang", () => {
    expect(ledFuerBehaelter(vor, 0, 150)).toEqual({ kette: "A", von: 0, anzahl: 9 });
  });
  it("Startposition wird gerundet", () => {
    // 420 / 16,667 = 25,2 → 25
    expect(ledFuerBehaelter(vor, 420, 200)).toEqual({ kette: "A", von: 25, anzahl: 12 });
  });
  it("mit Offset und ledStart auf einer Folgekette", () => {
    const b = { ...vor, ledStart: 48, offsetMm: 8 };
    // (420-8)/16,667 = 24,7 → 25 → 73
    expect(ledFuerBehaelter(b, 420, 200)).toEqual({ kette: "A", von: 73, anzahl: 12 });
  });
  it("genau 200 mm sind 12 LEDs, nicht 13", () => {
    expect(ledFuerBehaelter(vor, 0, 200).anzahl).toBe(12);
  });
  it("wird am Bodenende abgeschnitten", () => {
    expect(ledFuerBehaelter(vor, 700, 200)).toEqual({ kette: "A", von: 42, anzahl: 6 });
  });
});

describe("LED-Mapping richtung -1", () => {
  it("Bodenbereich liegt links vom Start", () => {
    expect(bodenBereich(rueck)).toEqual({ kette: "B", von: 48, anzahl: 48 });
  });
  it("Behälter am Anfang belegt ledStart abwärts", () => {
    expect(ledFuerBehaelter(rueck, 0, 150)).toEqual({ kette: "B", von: 87, anzahl: 9 });
  });
  it("Behälter bei 420 mm", () => {
    // idx = 95 - 25 = 70, Bereich 59..70
    expect(ledFuerBehaelter(rueck, 420, 200)).toEqual({ kette: "B", von: 59, anzahl: 12 });
  });
  it("wird am Bodenende abgeschnitten", () => {
    // idx = 95 - 42 = 53, Bereich 42..53 → begrenzt auf 48..53
    expect(ledFuerBehaelter(rueck, 700, 200)).toEqual({ kette: "B", von: 48, anzahl: 6 });
  });
});

describe("Kalibrierung", () => {
  it("Offset aus gemessener Position, beide Richtungen", () => {
    expect(offsetAusMessung(vor, 30, 510)).toBe(10);
    expect(offsetAusMessung(rueck, 65, 510)).toBe(10);
    const b = { ...vor, offsetMm: 10 };
    expect(ledFuerBehaelter(b, 510, 10).von).toBe(30);
    expect(ledFuerBehaelter({ ...rueck, offsetMm: 10 }, 510, 10).von).toBe(65);
  });
});
