# Lager-Hub

Das Gehirn des Lagers von lindenweg16.de im Heimnetz. Der Hub verwaltet Lagerplätze, Behälter und Mengen. Er steuert die LED-Leisten am IVAR-Regal per MQTT, bedient die Wiegestation und führt durch das Picken. Mit dem ERP (WordPress-Plugin auf IONOS) spricht er **nur ausgehend und gebündelt**: höchstens 1 Request pro 10 s, die meisten davon mit Antwort 304.

Stack: Next.js 15 (App Router) · TypeScript · Tailwind 4 · Prisma 6 mit SQLite · mqtt.js · Docker Compose mit Mosquitto, auf Unraid.

| Dokument | Inhalt |
|---|---|
| [`docs/lager-api.md`](docs/lager-api.md) | Schnittstelle ERP ⇄ Hub (v1.0), gilt für beide Repos |
| [`docs/geraete.md`](docs/geraete.md) | Vertrag mit der Firmware: MQTT-Topics, Stations-API, OLED |
| [`docs/hardware-pruefliste.md`](docs/hardware-pruefliste.md) | Was auf der echten Hardware noch zu prüfen ist |

## Installation auf Unraid

Voraussetzung: Das Compose-Plugin ist installiert (Community Apps: „Docker Compose Manager“), oder `docker compose` läuft per SSH.

1. Repo auf den Server holen, z. B. nach `/mnt/user/appdata/lager-hub-src`:

   ```bash
   git clone https://github.com/Marfinho/lindenweg16-lager.git /mnt/user/appdata/lager-hub-src
   ```

2. `.env` anlegen und ausfüllen:

   ```bash
   cd /mnt/user/appdata/lager-hub-src && cp .env.example .env && nano .env
   ```

   | Variable | Inhalt |
   |---|---|
   | `ERP_URL` | `https://lindenweg16.de/wp-json/lw16/v1/lager` |
   | `ERP_USER`, `ERP_APP_PASSWORD` | WP-Benutzer `lagerhub` mit Capability `lw16_lager_sync`, dazu ein Anwendungspasswort (Profil → Anwendungspasswörter) |
   | `STATION_TOKEN` | langer Zufallswert (`openssl rand -hex 24`), steht auch in der Stations-Firmware |
   | `MQTT_USER`, `MQTT_PASS` | Zugang für Hub, Regal und Station |
   | `LOGIN_PASSWORD` | Passwort für die Web-Oberfläche |

   Die Zeilen `DATABASE_URL` und `MQTT_URL` am Ende gelten nur für die lokale Entwicklung. Im Container überschreibt Compose sie.

3. Starten:

   ```bash
   docker compose up -d --build
   ```

   - Die Daten liegen in `/mnt/user/appdata/lager-hub` (SQLite `lager.db`, Mosquitto-Persistenz). Ändern lässt sich das mit `APPDATA` in der `.env`.
   - Beim Start laufen die Migrationen (`prisma migrate deploy`) automatisch.
   - Der Healthcheck fragt `/api/health` ab.

4. Den Hub im Browser öffnen: `http://<unraid-ip>:3000`. Dann:
   - unter **Böden** die Böden anlegen, oder einmalig `docker exec lager-hub node prisma/seed.mjs` für 13 Beispielböden ausführen;
   - unter **Sync** auf „Jetzt synchronisieren“ tippen, damit die Artikel kommen.

5. Tablet an der Station einmalig mit `http://lager.local:3000/station?t=<STATION_TOKEN>` öffnen. Danach merkt es sich das ein Jahr lang per Cookie.

### Name im Heimnetz: `lager.local`, `lager.lan` oder `lager.home.arpa`

Es funktionieren alle drei. Der Hub prüft den Hostnamen nicht.

- **Router-DNS (empfohlen):** Einen lokalen DNS-Eintrag auf die Unraid-IP setzen.
  - Pi-hole/AdGuard Home: „Local DNS records“.
  - OPNsense/pfSense/OpenWrt: „Host Overrides“ bzw. „Hostnames“.
  - Die FRITZ!Box kennt keine freien DNS-Einträge, sie löst nur Gerätenamen als `<name>.fritz.box` auf. Den Unraid-Server dort „lager“ nennen, dann geht `lager.fritz.box`, oder für `lager.lan` einen DNS-Dienst wie Pi-hole davorschalten.
  - `lager.lan` und `lager.home.arpa` laufen damit auf allen Geräten zuverlässig. `home.arpa` ist dafür offiziell reserviert.
  - `lager.local` als Router-DNS-Eintrag geht auch. Android und iOS fragen `.local` aber oft nur per mDNS ab und ignorieren dann den Router.
- **mDNS für `lager.local`:** Der Hub kann `lager.local` selbst per mDNS beantworten. Dafür braucht er das Host-Netzwerk:

  ```bash
  docker compose -f docker-compose.yml -f docker-compose.mdns.yml up -d --build
  ```

  Optional in der `.env`: `MDNS_IP=<unraid-ip>` (sonst die erste IPv4 des Hosts) und `MDNS_HOSTNAME=lager.local`.

**Port:** Das ERP verlinkt standardmäßig auf `http://lager.local`, also auf Port 80. Den belegt auf Unraid meist die Weboberfläche. Es gibt zwei Möglichkeiten:
- In den ERP-Einstellungen `HUB_URL = http://lager.local:3000` setzen (am einfachsten).
- `HUB_PORT=80` setzen und die Unraid-Oberfläche auf einen anderen Port legen.

**Nur im LAN:** Für 3000 und 1883 im Router **keine** Portweiterleitung einrichten. Mosquitto lässt sich zusätzlich mit `MQTT_BIND=<unraid-ip>` an die LAN-Schnittstelle binden.

### Update

```bash
cd /mnt/user/appdata/lager-hub-src && git pull && docker compose up -d --build
```

## Bedienung

| Seite | Zweck |
|---|---|
| `/` | Regal-Ansicht: maßstäbliche Vorderansicht mit allen Behältern und der LED-Leiste jedes Bodens, live (blinkt, pulst, gedimmt wie am Regal). Darunter „Leuchtet gerade“ mit Zweck, Boden, mm-Bereich, Kette, LED-Indizes und Restzeit. Suche nach SKU, Name oder Behälter, Antippen eines Behälters zeigt den Inhalt |
| `/zeigen?sku=…` / `?behaelter=…` | LED blau für 60 s, Lagerort groß als Text (verlinkt das ERP) |
| `/einlagern` | Behälter scannen/eintippen, anlegen, Artikel zuordnen, Menge, Platz suchen (LED grün), bestätigen |
| `/inventur` | Zählung je Behälter, Abweichungen, Behälter, die über 90 Tage nicht gezählt wurden |
| `/boeden` | **Regalaufbau**: Sektionen (IVAR-Felder) mit Breite, Tiefe, Höhe der Seitenteile, Bodenstärke und den Höhen der Böden, mit Vorschau. Daraus berechnet der Hub Länge, Tiefe und lichte Höhe jedes Bodens. Darunter LED-Kalibrierung je Boden (Index testen, Offset aus Messung) und Behältertypen |
| `/etiketten` (`?sku=` vom ERP) | neue Behälter-IDs, Vorschau 90 × 29 mm, Druck über die Druckwarteschlange des ERP |
| `/picken`, `/picken/{id}` | Picklisten; die Ansicht holt die Liste beim Öffnen aus dem ERP |
| `/station` | Tablet neben der Waage: live per SSE, große Schrift, OK/Abbruch/Tara |
| `/sync` | Abgleich, Warteschlange, abgelehnte Buchungen, „Jetzt synchronisieren“ |

### Regalaufbau

- Höhe eines Bodens = **Oberkante über dem Fußboden** in mm. Lichte Höhe = Abstand zur Unterkante des nächsten Bodens; über dem obersten Boden gilt „Frei über oberstem“.
- Die Böden werden je Sektion von unten nach oben nummeriert (A1 = unten). Kommt ein Boden dazu, rücken die Nummern darüber nach. Behälter, Reservierungen und LED-Einstellungen bleiben dabei beim physischen Boden, und das ERP erfährt die neuen Platznamen beim nächsten Sync. Etiketten, auf denen der Platz steht, dann neu drucken.
- Abgelehnt wird, wenn ein belegter Boden wegfällt oder ein Behälter nicht mehr passt (Breite, Höhe, Tiefe).
- Neue Böden bekommen einen LED-Vorschlag am Ende ihrer Kette. Danach unter „Böden und LED-Kalibrierung“ kalibrieren.

## Fachliche Regeln

**Platzvergabe (Best Fit)**
- Ein Behälter passt auf einen Boden, wenn Höhe und Tiefe passen. Bei `drehbar` wird auch die Drehung um 90° geprüft; dann liegt die Tiefe entlang der Bodenkante.
- Zu jedem Nachbarbehälter bleiben 10 mm frei, zur Bodenkante nicht.
- Gewählt wird die kleinste passende Lücke. Bei Gleichstand gilt: Zone des Artikels, dann die niedrigere Ebene (Ebene 1 = unten), dann ungedreht.
- Eine Reservierung hält 2 min und verfällt dann automatisch.
- Ohne freien Platz, aber mit genug Summe an Lücken: Vorschlag „Boden X zusammenschieben“, der ganze Boden pulsiert gelb.

**LED-Mapping**
- `idx = ledStart + richtung · round((startMm − offsetMm) / 16,667)`, `anzahl = ceil(breite / 16,667)`.
- Der Hub sendet immer den kleinsten Index als `von`. Bei `richtung = −1` ist das `idx − anzahl + 1`.
- Bereiche werden auf den Boden begrenzt.

**Wiegen**
- `Menge = (brutto − tara) / Stückgewicht`. Liegt der Nachkommarest bei 0,3 bis 0,7, heißt es „nachzählen“, gebucht wird dann nicht.
- Gewogen wird nur, wenn genau ein Artikel im Behälter liegt. Mischbehälter werden am Handy oder Tablet gezählt.

**Buchungsarten**

| Vorgang | Buchungsart |
|---|---|
| Wiegen „bestand“ | `zugang`/`entnahme` (Differenz) |
| Inventur | `inventur` |
| Korrektur am Tablet | `korrektur` |
| Picken | `kommission` mit `order_id` und `pickliste_id` |

**Picken**
- Planung nach dem Reste-Prinzip: Behälter mit der kleinsten Menge zuerst, damit sie leer werden. Reicht ein Behälter nicht, wird verteilt; was fehlt, wird Fehlmenge.
- Die Schritte sind nach Laufweg sortiert (Sektion, Ebene, mm).
- LEDs: der aktuelle Schritt blinkt blau, die weiteren leuchten blau gedimmt.
- Beim Bestätigen wird die Menge auf die Bestellungen der Position verteilt. Das gilt auch für Sammelpicklisten, die am Ende eine Packliste je Bestellung zeigen.
- Der Start wird im Hintergrund ans ERP gemeldet. Ist das ERP offline, wird die Meldung nachgeholt. Bei einer Storno-Meldung bricht der Hub ab.

**ERP-Sync**

| Vorgang | Takt |
|---|---|
| Artikel holen | alle 15 min (ETag, `seit`) |
| Fallback: offene Picklisten | alle 15 min, in `/sync` abschaltbar |
| Push | alle 5 min, außerdem 30 s nach Pick-Ende |

- Ein Push-Request enthält max. 200 Buchungen, 500 Orte und 20 Picklisten. Er ist idempotent über die Buchungs-UUID.
- Bei Fehlern: Backoff 1, 2, 5, 15 min. Die Warteschlange bleibt erhalten.
- Der globale Rate-Limiter lässt nie mehr als 1 Request pro 10 s ans ERP.
- Die Stations-API ruft nie das Internet auf.

## Entwicklung

```bash
npm install
cp .env.example .env              # LOGIN_PASSWORD, STATION_TOKEN setzen
npx prisma migrate dev
npm run db:seed                    # 13 Beispielböden, 3 Kartontypen
npm test                           # Vitest
npm run dev
```

### Simulator (ohne Hardware)

Terminal 1:

```bash
STATION_TOKEN=station-dev LOGIN_PASSWORD=lager npm run sim
```

Der Simulator startet einen MQTT-Broker (Port 1883), den ERP-Mock (Port 4010), ein Regal, das die LEDs als ASCII-Zeile pro Boden zeigt, und eine interaktive Station (`scan 1`, `gewicht 250`, `tara`, `+10`, `ref 10 812`, `zaehlen`, `platz`, `ok`, `pick`, `neustart` …).

Terminal 2: den Hub so starten, wie der Simulator es ausgibt:

```bash
MQTT_URL=mqtt://localhost:1883 ERP_URL=http://localhost:4010/wp-json/lw16/v1/lager ERP_USER=lagerhub ERP_APP_PASSWORD=geheim ERP_MIN_ABSTAND_MS=500 STATION_TOKEN=station-dev LOGIN_PASSWORD=lager npm run dev
```

Automatischer Durchlauf (Sync, Einlagern per Waage, Zeigen, Picken mit Waage, Push):

```bash
STATION_TOKEN=station-dev LOGIN_PASSWORD=lager npm run sim -- --demo
```

`ERP_MIN_ABSTAND_MS` verkürzt den 10-s-Abstand nur, wenn `ERP_URL` auf `localhost` zeigt. Gegen das echte ERP gilt immer 10 s.

Regal-Legende im Simulator:

| Zeichen | Bedeutung |
|---|---|
| `.` | aus |
| `G B Y R` | an |
| `g b y r` | blinkt/pulst |
| `+` | gedimmt |
| `X` | Test-LED |

## Aufbau

```
src/
  app/                  Seiten (mobile first) und API-Routen
    api/station/*       Wiegestation (X-Station-Token), SSE, Long-Poll
    api/ui/*            Web-Oberfläche (Session-Cookie)
  lib/
    domain/             reine Logik: Best Fit, LED-Mapping, Menge, Pick-Plan, OLED
    services/           Fachlogik mit DB: Platzvergabe, Lager, Station, Picken, Etiketten
    mqtt/               LED-Zustand pro Kette, MQTT-Client
    erp/                ERP-Client, Drossel, Sync-Dienst und Worker
    station/            Live-Bus (SSE), Befehls-Queue (Long-Poll)
  instrumentation.ts    startet MQTT, Jobs, Sync-Worker, mDNS im Next-Prozess
  middleware.ts         Login, Station-Token, Geräte-Cookie fürs Tablet
prisma/                 Schema, Migrationen, Seed
sim/                    Simulator und ERP-Mock
tests/                  Vitest
docker/                 Entrypoint, Mosquitto-Konfiguration
```
