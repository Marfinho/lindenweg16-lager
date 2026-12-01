# Gerätevertrag: Regal-Controller und Wiegestation

Stand: Hub 0.1.0. Diese Datei beschreibt, was die Firmware erwarten kann und was der Hub erwartet.

## MQTT (Mosquitto im LAN, Port 1883, mit Benutzer und Passwort)

| Topic | Payload | Richtung | QoS / retain |
|---|---|---|---|
| `l16/lager/led/set` | `{"kette":"A","von":120,"anzahl":9,"farbe":"gruen","modus":"blink","dauer_s":120,"hell":40}` | Hub → Regal | 1 |
| `l16/lager/led/clear` | `{"kette":"A","von":120,"anzahl":9}` oder `{}` (alles aus) | Hub → Regal | 1 |
| `l16/lager/led/test` | `{"kette":"A","index":57}` | Hub → Regal | 1 |
| `l16/lager/regal/status` | `online` / `offline` | Regal → Hub | 1, retained, Last Will `offline` |
| `l16/lager/station/status` | `online` / `offline` | Station → Hub | 1, retained, Last Will `offline` |

Felder von `led/set`:
- `von` ist immer der **kleinste** Index, der Bereich ist `[von, von + anzahl)`. Auch bei rückwärts verlegten Böden (`richtung = −1`) rechnet der Hub das bereits um.
- `farbe`: `gruen` | `blau` | `gelb` | `rot`.
- `modus`:
  - `an`: dauerhaft;
  - `blink`: ca. 2 Hz an/aus;
  - `puls`: langsam auf- und abdimmen.
- `dauer_s` (optional): Danach schaltet das Regal den Bereich selbst aus. Fehlt der Wert, bleibt der Bereich an bis zum `clear`.
- `hell` (optional, 0–255, Standard 255): Helligkeit. Der Hub schickt `hell: 40` für die „weiteren Schritte“ beim Picken (blau gedimmt).
- Ein späteres `set` überschreibt einen überlappenden Bereich. Nach `clear` sendet der Hub die darunterliegenden Bereiche selbst neu. Das Regal muss sich nichts merken.

Neustart: Nach dem Verbinden veröffentlicht das Regal `online` (retained). Der Hub schickt dann `clear {}` und anschließend alle aktiven Bereiche mit ihrer Restdauer.

`led/test` lässt die LED kurz weiß aufleuchten (ca. 5 s). Damit wird kalibriert.

## Stations-API (HTTP im LAN, Header `X-Station-Token`)

Basis: `http://<hub>:3000`. Alle Antworten sind JSON. `anzeige` hat immer 4 Zeilen à max. 16 Zeichen, nur ASCII (Umlaute werden zu ae/oe/ue). Fehler kommen im Format `{code, message, data:{status, anzeige?}}`; `data.anzeige` gehört dann aufs OLED.

| Methode | Pfad | Body | Antwort (Auszug) |
|---|---|---|---|
| GET | `/api/station/behaelter/{id}` | – | `bekannt`, `taraG`, `inhalt[]` (mit `stueckgewichtG`), `platz`, `reservierung`, `wiegbar`, `pick:{schrittId, sku, mengeSoll, mengeVorher, stueckgewichtG}` oder `null`, `anzeige` |
| POST | `/api/station/behaelter/{id}/tara` | `{taraG}` | legt unbekannte IDs an |
| POST | `/api/station/behaelter/{id}/referenz` | `{artikelId?, stueckgewichtG, referenzN}` | ohne `artikelId` nur bei genau einem Artikel, sonst 409 `artikel_waehlen` |
| POST | `/api/station/behaelter/{id}/wiegung` | `{bruttoG, aktion: "bestand"\|"inventur"\|"pick"}` | `menge`, `delta` bzw. `entnommen`, oder `nachzaehlen:true` |
| POST | `/api/station/platz/suche` | `{behaelterId}` | `art: platz\|zusammenschieben\|kein_platz`, `boden`, `startMm`, `gedreht` |
| POST | `/api/station/platz/bestaetigen` | `{behaelterId}` | eingelagert, LED aus |
| POST | `/api/station/platz/freigeben` | `{behaelterId}` | Abbruch, LED aus |
| POST | `/api/station/live` | `{zustand, gewichtG, stabil, behaelterId?}` | alle 500 ms und bei jedem Zustandswechsel |
| GET | `/api/station/befehl` | – | Long-Poll bis 25 s: `{befehl:"ok"\|"abbruch"\|"tara"}` oder 204 |
| GET | `/api/station/regal` | – | Bodenkonfiguration (Ketten, Start, Anzahl, Richtung) |

Fehlercodes der Wiegung (HTTP 409): `tara_fehlt`, `artikel_waehlen`, `manuell_zaehlen` (Mischbehälter), `referenz_fehlt`, `kein_pick`.

**Live-Zählung beim Picken:** Die Station rechnet lokal `entnommen = mengeVorher − round((gewicht − tara) / stueckgewichtG)` und zeigt bei `entnommen == mengeSoll` „OK“. Erst die Taste OK schickt `wiegung` mit `aktion: "pick"`. Dann bucht der Hub.

**Zustände** (`zustand` in `/live`, frei wählbar, das Tablet kennt diese Texte): `BEREIT`, `SCAN`, `TARA`, `REFERENZ`, `WIEGEN`, `ZAEHLEN`, `PICK`, `PLATZ`, `EINLAGERN`, `FEHLER`.

Antwortzeit im LAN: unter 50 ms (gemessen 5–25 ms). Der Hub ruft im Request-Pfad nie das Internet auf.
