/** Typen der ERP-Lager-API v1.0 (docs/lager-api.md). */

export const API_HAUPTVERSION = "1";

export interface ErpStatus {
  api: string;
  zeit: string;
  picklisten_offen: number;
  letzter_sync: string | null;
}

export interface ErpArtikel {
  id: number;
  sku: string;
  name: string;
  typ: "fertig" | "halbzeug" | "filament" | "set" | "sonstig";
  lagergefuehrt: boolean;
  aktiv: boolean;
  woo_produkt_id: number | null;
  woo_bestand: number | null;
  erp_bestand: number | null;
  set_komponenten: { artikel_id: number; sku: string; menge: number }[] | null;
  geaendert: string;
}

export interface ErpArtikelAntwort {
  artikel: ErpArtikel[];
  naechste_seite: number | null;
  stand: string;
}

export interface ErpHerkunft {
  order_id: number;
  menge: number;
  aus: string;
}

export interface ErpPickPosition {
  id: number;
  artikel_id: number;
  sku: string;
  bezeichnung: string;
  menge_soll: number;
  menge_ist: number | null;
  herkunft: ErpHerkunft[];
}

export interface ErpBestellung {
  order_id: number;
  nummer: string;
  kunde: string;
}

export type PicklistenStatus = "offen" | "in_arbeit" | "fertig" | "fehlmenge" | "storniert";

export interface ErpPickliste {
  id: number;
  typ: "auftrag" | "sammel";
  status: PicklistenStatus;
  version: number;
  bestellungen: ErpBestellung[];
  erstellt: string;
  geaendert: string;
  positionen: ErpPickPosition[];
}

export interface ErpPicklistenAntwort {
  picklisten: ErpPickliste[];
  stand: string;
}

export interface SyncBuchung {
  uuid: string;
  zeit: string;
  artikel_id: number;
  menge_delta: number;
  art: string;
  behaelter_id: string | null;
  pickliste_id: number | null;
  order_id: number | null;
  quelle: string;
}

export interface SyncOrt {
  artikel_id: number;
  menge_physisch: number;
  orte: { behaelter_id: string; boden: string; start_mm: number; menge: number }[];
}

export interface SyncPickliste {
  id: number;
  version: number;
  status: "fertig" | "fehlmenge";
  positionen: { id: number; menge_ist: number }[];
}

export interface SyncAnfrage {
  hub_zeit: string;
  buchungen: SyncBuchung[];
  orte: SyncOrt[];
  picklisten: SyncPickliste[];
}

export interface SyncAntwort {
  ok: string[];
  doppelt: string[];
  fehler: { uuid: string; code: string; message: string }[];
  picklisten: { id: number; status: string; version: number }[];
  stand: string;
}

export interface EtikettenAnfrage {
  drucker_id?: string;
  etiketten: { behaelter_id: string; artikel_sku: string; artikel_name: string; zeile2: string }[];
}

export interface EtikettenAntwort {
  job_id: number;
  seiten: number;
  status: string;
}

export interface ErpFehlerBody {
  code: string;
  message: string;
  // status ist meist der HTTP-Status, bei 409 einer stornierten Liste aber "storniert"
  data?: { status?: number | string; felder?: string[] } & Record<string, unknown>;
}
