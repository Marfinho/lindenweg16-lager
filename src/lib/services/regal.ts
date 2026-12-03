import type { Boden, PrismaClient, Sektion } from "@prisma/client";
import { prisma as defaultPrisma } from "../db";
import { FachFehler } from "../fehler";
import { MM_PRO_LED } from "../domain/konstanten";
import { gestapelt, lichteHoehen, pruefeSektion, STANDARD_SEKTION, type SektionMasse } from "../domain/regal";
import { belegteBreite, masseVon, ortGeaendert } from "./platzvergabe";

export interface BodenGeometrie {
  id: string;
  ebene: number;
  zone: string | null;
  /** Oberkante über dem Fußboden; `geschaetzt`, wenn noch nicht vermessen. */
  hoeheUeberBodenMm: number;
  geschaetzt: boolean;
  laengeMm: number;
  hoeheMm: number;
  tiefeMm: number;
  ledKette: string;
  ledStart: number;
  ledAnzahl: number;
  offsetMm: number;
  richtung: number;
}

export interface SektionGeometrie extends SektionMasse {
  sektion: string;
  reihenfolge: number;
  /** false = Sektion noch nicht im Regal-Editor gespeichert, Maße aus den Böden abgeleitet. */
  gespeichert: boolean;
  /** Böden von oben nach unten (wie im Regal zu sehen). */
  boeden: BodenGeometrie[];
}

/** Geometrie aller Sektionen. Fehlende Angaben werden aus den Böden abgeleitet. */
export function geometrie(sektionen: Sektion[], boeden: Boden[]): SektionGeometrie[] {
  const ids = [...new Set([...sektionen.map((s) => s.id), ...boeden.map((b) => b.sektion)])];
  const out = ids.map((id, i): SektionGeometrie => {
    const s = sektionen.find((x) => x.id === id);
    const eigene = boeden.filter((b) => b.sektion === id).sort((a, b) => a.ebene - b.ebene);
    const staerke = s?.bodenStaerkeMm ?? STANDARD_SEKTION.bodenStaerkeMm;
    const stapel = gestapelt(eigene, staerke);
    const pos = eigene.map((b, k) => b.hoeheUeberBodenMm ?? stapel[k]);
    const oben = eigene.at(-1);
    const masse: SektionMasse = s ?? {
      breiteMm: Math.max(STANDARD_SEKTION.breiteMm, ...eigene.map((b) => b.laengeMm)),
      tiefeMm: Math.max(0, ...eigene.map((b) => b.tiefeMm)) || STANDARD_SEKTION.tiefeMm,
      hoeheMm: oben ? (pos.at(-1) ?? 0) + oben.hoeheMm + staerke : STANDARD_SEKTION.hoeheMm,
      bodenStaerkeMm: staerke,
      obenFreiMm: oben?.hoeheMm ?? STANDARD_SEKTION.obenFreiMm,
    };
    return {
      sektion: id,
      reihenfolge: s?.reihenfolge ?? 100 + i,
      gespeichert: !!s,
      breiteMm: masse.breiteMm,
      tiefeMm: masse.tiefeMm,
      hoeheMm: Math.max(masse.hoeheMm, ...pos.map((p) => p + staerke)),
      bodenStaerkeMm: masse.bodenStaerkeMm,
      obenFreiMm: masse.obenFreiMm,
      boeden: eigene
        .map((b, k) => ({
          id: b.id,
          ebene: b.ebene,
          zone: b.zone,
          hoeheUeberBodenMm: pos[k],
          geschaetzt: b.hoeheUeberBodenMm == null,
          laengeMm: b.laengeMm,
          hoeheMm: b.hoeheMm,
          tiefeMm: b.tiefeMm,
          ledKette: b.ledKette,
          ledStart: b.ledStart,
          ledAnzahl: b.ledAnzahl,
          offsetMm: b.offsetMm,
          richtung: b.richtung,
        }))
        .reverse(),
    };
  });
  return out.sort((a, b) => a.reihenfolge - b.reihenfolge || a.sektion.localeCompare(b.sektion));
}

export async function regalAufbau(db: PrismaClient = defaultPrisma) {
  const [sektionen, boeden] = await Promise.all([db.sektion.findMany(), db.boden.findMany()]);
  return geometrie(sektionen, boeden);
}

export interface AufbauEingabe {
  sektionen: (SektionMasse & {
    id: string;
    reihenfolge: number;
    /** Böden mit Oberkante über dem Fußboden. `id` = vorhandener Boden (bleibt mit LED-Einstellung erhalten), ohne = neu. */
    boeden: { id?: string | null; hoeheUeberBodenMm: number; zone?: string | null }[];
  })[];
}

export interface AufbauErgebnis {
  umbenannt: { von: string; nach: string }[];
  neu: string[];
  geloescht: string[];
}

/**
 * Regalaufbau speichern. Böden werden je Sektion von unten nach oben durchnummeriert (A1 = unten).
 * Vorhandene Böden behalten LED-Einstellungen und Behälter, auch wenn sich ihre Nummer ändert.
 * Abgelehnt wird, wenn ein belegter Boden wegfällt oder ein Behälter nicht mehr passt.
 */
export async function aufbauSpeichern(e: AufbauEingabe, db: PrismaClient = defaultPrisma): Promise<AufbauErgebnis> {
  // --- Eingabe prüfen ---
  const fehler: string[] = [];
  const sektionIds = e.sektionen.map((s) => s.id);
  if (new Set(sektionIds).size !== sektionIds.length) fehler.push("Sektionsbuchstabe doppelt");
  for (const s of e.sektionen) {
    if (!/^[A-Z]$/.test(s.id)) fehler.push(`Sektion "${s.id}": ein Großbuchstabe A–Z`);
    fehler.push(...pruefeSektion(s.id, s, s.boeden.map((b) => b.hoeheUeberBodenMm)));
  }
  const genannt = e.sektionen.flatMap((s) => s.boeden.map((b) => b.id).filter((x): x is string => !!x));
  if (new Set(genannt).size !== genannt.length) fehler.push("Ein Boden ist mehrfach angegeben");
  if (fehler.length) throw new FachFehler("lager_ungueltig", fehler.join("; "), 400, { fehler });

  return db.$transaction(async (tx) => {
    const vorhanden = await tx.boden.findMany();
    const unbekannt = genannt.filter((id) => !vorhanden.some((b) => b.id === id));
    if (unbekannt.length) throw new FachFehler("lager_nicht_gefunden", `Boden ${unbekannt.join(", ")} gibt es nicht`, 404);

    const behaelter = await tx.behaelter.findMany({
      where: { OR: [{ bodenId: { not: null } }, { reserviertBodenId: { not: null } }] },
      include: { typ: true, inhalt: true },
    });

    // --- Zielzustand berechnen ---
    interface Ziel {
      alt: string | null;
      id: string;
      sektion: string;
      ebene: number;
      hoeheUeberBodenMm: number;
      laengeMm: number;
      hoeheMm: number;
      tiefeMm: number;
      zone: string | null | undefined;
    }
    const ziele: Ziel[] = [];
    for (const s of e.sektionen) {
      const sortiert = [...s.boeden].sort((a, b) => a.hoeheUeberBodenMm - b.hoeheUeberBodenMm);
      const lichte = lichteHoehen(s, sortiert.map((b) => b.hoeheUeberBodenMm));
      sortiert.forEach((b, i) => {
        ziele.push({
          alt: b.id ?? null,
          id: `${s.id}${i + 1}`,
          sektion: s.id,
          ebene: i + 1,
          hoeheUeberBodenMm: b.hoeheUeberBodenMm,
          laengeMm: s.breiteMm,
          hoeheMm: lichte[i],
          tiefeMm: s.tiefeMm,
          zone: b.zone,
        });
      });
    }

    // --- Wegfallende Böden dürfen nicht belegt sein ---
    const geloescht = vorhanden.filter((b) => !genannt.includes(b.id)).map((b) => b.id);
    const konflikte: string[] = [];
    for (const id of geloescht) {
      const n = behaelter.filter((x) => x.bodenId === id || x.reserviertBodenId === id).length;
      if (n) konflikte.push(`${id} fällt weg, dort stehen ${n} Behälter`);
    }

    // --- Passen die Behälter noch? ---
    for (const z of ziele) {
      if (!z.alt) continue;
      for (const x of behaelter) {
        const m = masseVon(x);
        if (!m) continue;
        if (x.bodenId === z.alt && x.startMm != null) {
          const tiefe = x.gedreht ? m.breiteMm : m.tiefeMm;
          if (x.startMm + belegteBreite(x) > z.laengeMm) konflikte.push(`${x.id} auf ${z.alt} ragt über die neue Breite`);
          if (m.hoeheMm > z.hoeheMm) konflikte.push(`${x.id} auf ${z.alt} ist höher (${m.hoeheMm} mm) als die neue lichte Höhe (${z.hoeheMm} mm)`);
          if (tiefe > z.tiefeMm) konflikte.push(`${x.id} auf ${z.alt} ist tiefer als der Boden`);
        }
      }
    }
    if (konflikte.length) throw new FachFehler("lager_konflikt", konflikte.join("; "), 409, { fehler: konflikte });

    // --- Anwenden ---
    for (const id of geloescht) await tx.boden.delete({ where: { id } });

    // Umbenennen in zwei Schritten (A3→A4 und A4→A5 gleichzeitig): erst auf Zwischennamen.
    // Behaelter.bodenId folgt per ON UPDATE CASCADE, reserviertBodenId hat keinen Fremdschlüssel.
    const umbenannt = ziele.filter((z) => z.alt && z.alt !== z.id).map((z) => ({ von: z.alt!, nach: z.id }));
    for (const u of umbenannt) {
      await tx.boden.update({ where: { id: u.von }, data: { id: `~${u.von}` } });
      await tx.behaelter.updateMany({ where: { reserviertBodenId: u.von }, data: { reserviertBodenId: `~${u.von}` } });
    }
    for (const u of umbenannt) {
      await tx.boden.update({ where: { id: `~${u.von}` }, data: { id: u.nach } });
      await tx.behaelter.updateMany({ where: { reserviertBodenId: `~${u.von}` }, data: { reserviertBodenId: u.nach } });
    }

    const nachKette = new Map<string, Boden[]>();
    const alle = await tx.boden.findMany();
    for (const b of alle) nachKette.set(b.ledKette, [...(nachKette.get(b.ledKette) ?? []), b]);

    const neu: string[] = [];
    for (const z of ziele) {
      const daten = {
        sektion: z.sektion,
        ebene: z.ebene,
        hoeheUeberBodenMm: z.hoeheUeberBodenMm,
        laengeMm: z.laengeMm,
        hoeheMm: z.hoeheMm,
        tiefeMm: z.tiefeMm,
        ...(z.zone !== undefined ? { zone: z.zone || null } : {}),
      };
      if (z.alt) {
        await tx.boden.update({ where: { id: z.id }, data: daten });
      } else {
        // Neuer Boden: LED-Werte als Vorschlag hinter das Ende der Kette der Sektion legen, danach unter /boeden kalibrieren.
        const nachbar = alle.find((b) => b.sektion === z.sektion);
        const kette = nachbar?.ledKette ?? "A";
        const richtung = nachbar?.richtung ?? 1;
        const anzahl = Math.max(1, Math.round(z.laengeMm / MM_PRO_LED));
        const ende = Math.max(0, ...(nachKette.get(kette) ?? []).map((b) => (b.richtung >= 0 ? b.ledStart + b.ledAnzahl : b.ledStart + 1)));
        const b = await tx.boden.create({
          data: { id: z.id, ...daten, zone: z.zone || null, ledKette: kette, richtung, ledAnzahl: anzahl, ledStart: richtung >= 0 ? ende : ende + anzahl - 1, offsetMm: 0 },
        });
        nachKette.set(kette, [...(nachKette.get(kette) ?? []), b]);
        neu.push(z.id);
      }
    }

    await tx.sektion.deleteMany({ where: { id: { notIn: sektionIds } } });
    for (const s of e.sektionen) {
      const d = { reihenfolge: s.reihenfolge, breiteMm: s.breiteMm, tiefeMm: s.tiefeMm, hoeheMm: s.hoeheMm, bodenStaerkeMm: s.bodenStaerkeMm, obenFreiMm: s.obenFreiMm };
      await tx.sektion.upsert({ where: { id: s.id }, create: { id: s.id, ...d }, update: d });
    }

    // Neue Platznamen ans ERP melden (über den nächsten Sync)
    const alteIds = new Set(umbenannt.map((u) => u.von));
    const betroffen = behaelter.filter((x) => x.bodenId && alteIds.has(x.bodenId)).flatMap((x) => x.inhalt.map((i) => i.artikelId));
    if (betroffen.length) await ortGeaendert(tx, betroffen);

    return { umbenannt, neu, geloescht };
  });
}
