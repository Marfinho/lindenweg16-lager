# Lager-Hub

Das Gehirn des Lagers von lindenweg16.de im Heimnetz: Lagerplätze, Behälter und Mengen, LED-Steuerung per MQTT, Wiegestation, Picken und gebündelter Abgleich mit dem ERP.

Stack: Next.js (App Router) · TypeScript · Tailwind · Prisma/SQLite · mqtt.js · Docker Compose mit Mosquitto (Unraid).

Schnittstelle zum ERP: [`docs/lager-api.md`](docs/lager-api.md).

## Stand

| Schritt | Inhalt | Status |
|---|---|---|
| a | Datenmodell + Platzvergabe (Best Fit, LED-Mapping, Mengenberechnung) | ✅ |
| b | LED/MQTT | offen |
| c | Stations-API | offen |
| d | Einlagern/Inventur-UI | offen |
| e | ERP-Sync | offen |
| f | Picken | offen |
| g | Etiketten | offen |
| h | Docker | offen |

## Entwicklung

```bash
npm install
cp .env.example .env
npx prisma migrate dev
npm run db:seed
npm test
```

## Regeln der Platzvergabe

- Ein Behälter passt auf einen Boden, wenn Höhe und Tiefe passen (bei `drehbar` auch um 90° gedreht; dann liegt die Tiefe entlang der Bodenkante).
- Zu jedem Nachbarbehälter bleiben 10 mm frei, zur Bodenkante nicht.
- Gewählt wird die kleinste passende Lücke. Gleichstand: Zone des Artikels, dann niedrigere Ebene (Ebene 1 = unten), dann ungedreht.
- Reservierung 2 min, danach verfällt sie automatisch.
- Kein Platz, aber genug Summe an Lücken auf einem Boden: Vorschlag „Boden X zusammenschieben“.

## LED-Mapping

`idx = ledStart + richtung · round((startMm − offsetMm) / 16,667)`, `anzahl = ceil(breite / 16,667)`.
Der Hub sendet immer den kleinsten Index als `von`; bei `richtung = −1` ist das `idx − anzahl + 1`.
Bereiche werden auf den Boden begrenzt.
