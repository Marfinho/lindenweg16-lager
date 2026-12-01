import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "lh_session";
const TAG_MS = 24 * 60 * 60 * 1000;
export const SESSION_DAUER_MS = 30 * TAG_MS;
export const GERAET_DAUER_MS = 365 * TAG_MS;

function geheimnis(): string {
  const basis = process.env.SESSION_SECRET || `${process.env.LOGIN_PASSWORD ?? ""}|${process.env.STATION_TOKEN ?? ""}`;
  return createHash("sha256").update(`lager-hub|${basis}`).digest("hex");
}

export function gleich(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Cookie-Wert: "<ablaufMs>.<art>.<hmac>" */
export function sessionErzeugen(art: "login" | "geraet", jetzt = Date.now()): { wert: string; maxAge: number } {
  const dauer = art === "geraet" ? GERAET_DAUER_MS : SESSION_DAUER_MS;
  const nutz = `${jetzt + dauer}.${art}`;
  const sig = createHmac("sha256", geheimnis()).update(nutz).digest("base64url");
  return { wert: `${nutz}.${sig}`, maxAge: Math.floor(dauer / 1000) };
}

export function sessionGueltig(wert: string | undefined, jetzt = Date.now()): boolean {
  if (!wert) return false;
  const teile = wert.split(".");
  if (teile.length !== 3) return false;
  const [ablauf, art, sig] = teile;
  const soll = createHmac("sha256", geheimnis()).update(`${ablauf}.${art}`).digest("base64url");
  return gleich(sig, soll) && Number(ablauf) > jetzt;
}

export function passwortRichtig(pw: string): boolean {
  const soll = process.env.LOGIN_PASSWORD;
  return !!soll && gleich(pw, soll);
}

export function stationTokenRichtig(token: string | null | undefined): boolean {
  const soll = process.env.STATION_TOKEN;
  return !!soll && !!token && gleich(token, soll);
}
