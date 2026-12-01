/**
 * Simulator: alles ohne Hardware testen.
 *
 *   npm run sim                      Broker + ERP-Mock + Regal + Station (interaktiv)
 *   npm run sim -- --demo            dazu ein automatischer Durchlauf (Einlagern, Picken)
 *   npm run sim -- --ohne=broker     z. B. wenn Mosquitto schon läuft
 *
 * Hub dazu in einem zweiten Terminal starten (siehe Ausgabe unten).
 */
import { createInterface } from "node:readline";
import { brokerStarten } from "./broker";
import { erpServerStarten } from "./erpServer";
import { RegalSim } from "./regal";
import { StationSim } from "./station";

const args = process.argv.slice(2);
const ohne = new Set((args.find((a) => a.startsWith("--ohne="))?.slice(7) ?? "").split(",").filter(Boolean));
const demo = args.includes("--demo");

const HUB = process.env.HUB_URL ?? "http://localhost:3000";
const TOKEN = process.env.STATION_TOKEN ?? "station-dev";
const MQTT_PORT = Number(process.env.SIM_MQTT_PORT ?? 1883);
const MQTT_URL = process.env.SIM_MQTT_URL ?? `mqtt://localhost:${MQTT_PORT}`;
const ERP_PORT = Number(process.env.SIM_ERP_PORT ?? 4010);
const LOGIN = process.env.LOGIN_PASSWORD ?? "lager";

const HILFE = `
Befehle der Station (Waage):
  scan <nr|id>        Behälter scannen, z. B. "scan 1" = L16-B-000001
  gewicht <g>         Gewicht auf der Waage setzen
  +<n> / -<n>         n Stück auflegen / entnehmen (nach Stückgewicht)
  tara                aktuelles Gewicht als Tara speichern (legt neuen Behälter an)
  ref <n> [artikelId] Referenz: n Stück liegen auf (Netto / n = Stückgewicht)
  zaehlen | inventur  Wiegen und buchen (bestand / inventur)
  pick                Pick-Entnahme über das Gewicht buchen
  platz               Platz suchen (LED grün)
  ok | ab             Taste OK / Abbruch
Regal:
  regal               LED-Bild ausgeben
  neustart            Regal neu starten (Hub muss Zustand erneut senden)
  hilfe | ende
`;

async function warteAufHub() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${HUB}/api/station/regal`, { headers: { "x-station-token": TOKEN } });
      if (r.ok) return true;
      if (r.status === 401) {
        console.error("[sim] Hub lehnt das Station-Token ab. STATION_TOKEN gleich setzen.");
        return false;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function login(): Promise<string> {
  const r = await fetch(`${HUB}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passwort: LOGIN }) });
  if (!r.ok) throw new Error(`Login fehlgeschlagen (${r.status}), LOGIN_PASSWORD prüfen`);
  return r.headers.get("set-cookie")!.split(";")[0];
}

async function ui(cookie: string, pfad: string, daten?: unknown) {
  const r = await fetch(`${HUB}${pfad}`, {
    method: daten !== undefined ? "POST" : "GET",
    headers: { cookie, ...(daten !== undefined ? { "content-type": "application/json" } : {}) },
    body: daten !== undefined ? JSON.stringify(daten) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${pfad}: ${j.message ?? r.status}`);
  return j;
}

/** Automatischer Durchlauf über die echte HTTP- und MQTT-Strecke. */
async function demoLauf(station: StationSim, regal: RegalSim) {
  const schritt = (t: string) => console.log(`\n==== ${t} ====`);
  const cookie = await login();

  schritt("Sync: Artikel aus dem ERP-Mock holen");
  const s = await ui(cookie, "/api/ui/sync/jetzt", {});
  console.log(s.ergebnisse.map((e: { info?: string; fehler?: string }) => e.info ?? e.fehler).join("\n"));

  for (const [nr, artikelId, stueck, sg] of [[1, 812, 30, 12.3], [2, 800, 6, 48], [3, 812, 2, 12.3]] as const) {
    const id = `L16-B-${String(nr).padStart(6, "0")}`;
    schritt(`Einlagern ${id}`);
    await ui(cookie, `/api/ui/behaelter/${id}`, { breiteMm: 200, hoeheMm: 150, tiefeMm: 250, drehbar: true });
    station.gewichtG = 0;
    await station.scan(String(nr));
    station.gewichtG = 180;
    await station.tara();
    station.gewichtG += 10 * sg;
    await station.referenz(10, artikelId);
    station.gewichtG += (stueck - 10) * sg;
    await station.wiegen("bestand");
    await station.platz();
    console.log(regal.bild());
    await station.ok();
  }

  schritt("Regal nach dem Einlagern");
  console.log(regal.bild());

  schritt("Zeigen: MFA");
  await fetch(`${HUB}/zeigen?sku=MFA`, { headers: { cookie } });
  await new Promise((r) => setTimeout(r, 300));
  console.log(regal.bild());

  schritt("Picken: Liste 123 (1× BSM, 2× MFA)");
  await ui(cookie, "/api/ui/picken/123/laden", {});
  let liste = await ui(cookie, "/api/ui/picken/123/start", {});
  await new Promise((r) => setTimeout(r, 300));
  console.log(regal.bild());
  while (liste.status === "in_arbeit") {
    const aktiv = liste.schritte.find((x: { id: number }) => x.id === liste.aktiverSchrittId);
    console.log(`→ ${aktiv.platz} · ${aktiv.behaelterId} · ${aktiv.mengeSoll} × ${aktiv.sku}`);
    // mit Waage: Behälter auflegen, Teile entnehmen, OK
    const info = await station.scan(aktiv.behaelterId.slice(6));
    const sg = info.pick?.stueckgewichtG ?? 0;
    station.gewichtG = (info.taraG ?? 0) + (info.pick?.mengeVorher ?? 0) * sg;
    station.stueck(-aktiv.mengeSoll);
    await station.ok();
    liste = await ui(cookie, "/api/ui/picken/123");
    await new Promise((r) => setTimeout(r, 200));
    console.log(regal.bild());
  }
  console.log(`Pickliste 123: ${liste.status}, Packliste:`);
  for (const b of liste.packliste) console.log(`  Bestellung ${b.nummer}: ${b.zeilen.map((z: { ist: number; soll: number; sku: string }) => `${z.ist}/${z.soll} ${z.sku}`).join(", ")}`);

  schritt("Push ans ERP (sonst 30 s nach Pick-Ende)");
  const p = await ui(cookie, "/api/ui/sync/jetzt", {});
  console.log(p.ergebnisse.map((e: { info?: string; fehler?: string }) => e.info ?? e.fehler).join("\n"));
  console.log("\nDemo fertig.");
}

async function main() {
  const stopper: (() => unknown)[] = [];
  if (!ohne.has("broker")) {
    try {
      const b = await brokerStarten(MQTT_PORT);
      stopper.push(b.stop);
    } catch (e) {
      console.warn(`[broker] Port ${MQTT_PORT} belegt (${(e as Error).message}), nutze vorhandenen Broker`);
    }
  }
  let erp: Awaited<ReturnType<typeof erpServerStarten>> | null = null;
  if (!ohne.has("erp")) erp = await erpServerStarten(ERP_PORT);

  console.log(`
Hub im zweiten Terminal starten:

  MQTT_URL=${MQTT_URL} \\
  ERP_URL=http://localhost:${ERP_PORT}/wp-json/lw16/v1/lager ERP_USER=lagerhub ERP_APP_PASSWORD=geheim \\
  ERP_MIN_ABSTAND_MS=500 STATION_TOKEN=${TOKEN} LOGIN_PASSWORD=${LOGIN} \\
  npm run dev

Tablet-Ansicht: ${HUB}/station?t=${TOKEN}
`);

  const regal = new RegalSim({ mqttUrl: MQTT_URL, hubUrl: HUB, token: TOKEN, leise: demo });
  if (!ohne.has("regal")) regal.start();
  const station = new StationSim({ hubUrl: HUB, token: TOKEN, mqttUrl: MQTT_URL });

  if (!(await warteAufHub())) {
    console.error(`[sim] Hub unter ${HUB} nicht erreichbar.`);
    if (demo) process.exit(1);
  }
  await regal.boedenLaden();
  if (!ohne.has("station")) station.start();

  const ende = async () => {
    station.stop();
    regal.stop();
    erp?.server.close();
    // Broker wartet sonst auf noch verbundene Clients (Hub)
    await Promise.race([Promise.all(stopper.map((s) => s())), new Promise((r) => setTimeout(r, 1000))]);
    process.exit(process.exitCode ?? 0);
  };

  if (demo) {
    try {
      await demoLauf(station, regal);
      if (erp) console.log(`ERP-Mock: ${erp.mock.gebucht.size} Buchungen, ${erp.mock.orte.size} Artikel mit Lagerorten, Pickliste 123: ${erp.mock.picklisten[0].status}`);
    } catch (e) {
      console.error("[demo]", e);
      process.exitCode = 1;
    }
    await ende();
    return;
  }

  console.log(HILFE);
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "station> " });
  rl.prompt();
  rl.on("line", async (zeile) => {
    const [cmd, ...rest] = zeile.trim().split(/\s+/);
    try {
      if (!cmd) {
        // nichts
      } else if (cmd === "scan") await station.scan(rest[0]);
      else if (cmd === "gewicht") station.gewichtG = Number(rest[0]);
      else if (/^[+-]\d+$/.test(cmd)) station.stueck(Number(cmd));
      else if (cmd === "tara") await station.tara();
      else if (cmd === "ref") await station.referenz(Number(rest[0]), rest[1] ? Number(rest[1]) : undefined);
      else if (cmd === "zaehlen") await station.wiegen("bestand");
      else if (cmd === "inventur") await station.wiegen("inventur");
      else if (cmd === "pick") await station.wiegen("pick");
      else if (cmd === "platz") await station.platz();
      else if (cmd === "ok") await station.ok();
      else if (cmd === "ab") await station.abbruch();
      else if (cmd === "regal") console.log(regal.bild());
      else if (cmd === "neustart") regal.neustart();
      else if (cmd === "hilfe") console.log(HILFE);
      else if (cmd === "ende") return ende();
      else console.log("unbekannt, 'hilfe' zeigt die Befehle");
    } catch (e) {
      console.error((e as Error).message);
    }
    rl.prompt();
  });
  rl.on("close", ende);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
