import type { PrismaClient } from "@prisma/client";
import QRCode from "qrcode";
import { prisma as defaultPrisma } from "../db";
import { FachFehler } from "../fehler";
import type { ErpClient } from "../erp/client";
import type { EtikettenAnfrage } from "../erp/types";
import { platzText } from "./lager";

export const MAX_ETIKETTEN_PRO_JOB = 50;
const PRAEFIX = "L16-B-";

export function behaelterId(nr: number) {
  return `${PRAEFIX}${String(nr).padStart(6, "0")}`;
}

/** Neue, fortlaufende Behälter-IDs anlegen (Status neu), optional mit Artikel und Typ. */
export async function neueBehaelter(anzahl: number, opt: { artikelId?: number | null; typId?: number | null } = {}, db: PrismaClient = defaultPrisma) {
  if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > 200) throw new FachFehler("lager_ungueltig", "Anzahl 1–200");
  if (opt.artikelId && !(await db.artikel.findUnique({ where: { id: opt.artikelId } }))) throw new FachFehler("lager_nicht_gefunden", "Artikel unbekannt", 404);
  return db.$transaction(async (tx) => {
    // Startwert: Zähler oder höchste vorhandene Nummer
    let z = await tx.zaehler.findUnique({ where: { name: "behaelter" } });
    if (!z) {
      const max = await tx.behaelter.findFirst({ where: { id: { startsWith: PRAEFIX } }, orderBy: { id: "desc" } });
      z = await tx.zaehler.create({ data: { name: "behaelter", wert: max ? Number(max.id.slice(PRAEFIX.length)) || 0 : 0 } });
    }
    const ids: string[] = [];
    let nr = z.wert;
    for (let i = 0; i < anzahl; i++) {
      // Lücken überspringen, falls IDs von Hand angelegt wurden
      do nr++;
      while (await tx.behaelter.findUnique({ where: { id: behaelterId(nr) } }));
      const id = behaelterId(nr);
      await tx.behaelter.create({
        data: { id, typId: opt.typId ?? null, ...(opt.artikelId ? { inhalt: { create: { artikelId: opt.artikelId, menge: 0 } } } : {}) },
      });
      ids.push(id);
    }
    await tx.zaehler.update({ where: { name: "behaelter" }, data: { wert: nr } });
    return ids;
  });
}

/** Etikettendaten: QR = nur die Behälter-ID, rechts ID groß, Artikelname, SKU, zeile2. */
export async function etikettenDaten(ids: string[], db: PrismaClient = defaultPrisma) {
  const beh = await db.behaelter.findMany({ where: { id: { in: ids } }, include: { inhalt: { include: { artikel: true } }, typ: true } });
  return ids.map((id) => {
    const b = beh.find((x) => x.id === id);
    if (!b) throw new FachFehler("lager_nicht_gefunden", `Behälter ${id} unbekannt`, 404);
    const a = b.inhalt[0]?.artikel;
    const mehr = b.inhalt.length > 1 ? ` +${b.inhalt.length - 1}` : "";
    return {
      behaelter_id: b.id,
      artikel_sku: a ? `${a.sku}${mehr}` : "",
      artikel_name: a?.name ?? "",
      zeile2: b.bodenId && b.startMm != null ? platzText(b.bodenId, b.startMm) : (b.typ?.name ?? ""),
    };
  });
}

/** QR als SVG für die Vorschau (ECC M, Ruhezone wie gedruckt). */
export function qrSvg(inhalt: string) {
  return QRCode.toString(inhalt, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
}

/**
 * Drucken über die Druckwarteschlange des ERP: ein Request pro Job, max. 50 Etiketten.
 * Das ERP rendert DK-11201 (90 × 29 mm) und stellt den Job in die Queue.
 */
export async function etikettenDrucken(ids: string[], client: ErpClient, druckerId?: string, db: PrismaClient = defaultPrisma) {
  if (ids.length === 0) throw new FachFehler("lager_ungueltig", "Keine Etiketten gewählt");
  const daten = await etikettenDaten([...new Set(ids)], db);
  const jobs: { job_id: number; seiten: number; status: string }[] = [];
  for (let i = 0; i < daten.length; i += MAX_ETIKETTEN_PRO_JOB) {
    const anfrage: EtikettenAnfrage = { etiketten: daten.slice(i, i + MAX_ETIKETTEN_PRO_JOB) };
    if (druckerId) anfrage.drucker_id = druckerId;
    const r = await client.etiketten(anfrage);
    jobs.push(r.daten!);
  }
  return jobs;
}
