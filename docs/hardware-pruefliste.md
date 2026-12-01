# Prüfliste für die echte Hardware

Alles hier hat der Simulator nicht abgedeckt oder nur nachgespielt. Diese Punkte bitte am Regal und an der Station prüfen.

## Regal-Controller (ESP32-S3, zwei WS2812B-Ketten)

- [ ] **Richtung und Start je Boden:** Unter `/boeden` → LED-Test den Index `ledStart` senden. Leuchtet die LED an der linken Bodenkante? Bei rückwärts verlegten Leisten `richtung = −1` setzen.
- [ ] **Offset:** Eine LED in der Bodenmitte testen, den Abstand zur linken Kante messen und „Offset übernehmen“. Danach einen Behälter bei bekanntem `startMm` zeigen lassen: Sitzt der Bereich ±1 LED genau?
- [ ] **Raster:** 60 LEDs/m = 16,667 mm. Bei Leisten mit Toleranz über 80 cm die rechte Kante prüfen. Bei mehr als einer LED Versatz ggf. `ledAnzahl` und den Offset anpassen.
- [ ] **Kettenlänge:** Index ab ca. 300 (7 Böden × 48) auf Kette A. Prüfen, ob die Firmware genug Puffer anlegt und die Spannung am Kettenende reicht (Einspeisung alle 2–3 Böden).
- [ ] **Helligkeit `hell`:** Ist gedimmtes Blau (`hell: 40`) neben blinkendem Blau gut zu unterscheiden? Bei Tageslicht und im Dunkeln.
- [ ] **Modus `puls`/`blink`:** Wirkt die Frequenz angenehm? Stört `blink` nicht andere Segmente (Timing der RMT-Ausgabe)?
- [ ] **`dauer_s` läuft im Regal ab,** auch wenn der Hub in der Zeit offline ist.
- [ ] **Neustart Regal:** Strom aus/an. Kommt `online` retained, sendet der Hub alles neu (z. B. laufender Pick)?
- [ ] **Last Will:** WLAN des Regals trennen. Zeigt das Tablet innerhalb von ca. 1,5 × Keepalive „Regal“ rot?
- [ ] **Stromaufnahme:** Worst Case „Zusammenschieben“ (ganzer Boden gelb) plus Pick-Segmente gleichzeitig. Netzteil und Sicherung prüfen.

## Wiegestation (ESP32-S3, NAU7802, QR-Scanner, OLED, Taster)

- [ ] **Kalibrierung NAU7802** mit Referenzgewicht. Drift über 30 min beobachten, ggf. automatische Nullpunktnachführung nur bei leerer Waage.
- [ ] **`stabil`-Erkennung:** Erst bei ruhigem Wert (z. B. 5 Messungen innerhalb ±0,5 g) `wiegung` erlauben.
- [ ] **Kleine Teile:** Stückgewicht unter ca. 2 g (Schrauben) mit der Auflösung der Waage testen. Kommt bei realem Rauschen häufig „nachzählen“? Dann eine größere Referenzmenge (`referenzN` 20–50) verwenden.
- [ ] **QR-Scanner:** Lesen die Etiketten DK-11201 (QR 22 mm, ECC M) zuverlässig, auch schräg und durch Folie?
- [ ] **OLED:** 4 × 16 Zeichen bei der gewählten Schrift. Werden die Texte aus `anzeige` ohne Umbruch dargestellt?
- [ ] **Long-Poll `/api/station/befehl`:** HTTP-Timeout der Firmware größer als 25 s einstellen (z. B. 30 s). Nach 204 sofort neu verbinden.
- [ ] **Live-Takt:** 500 ms `POST /live`, die Messung darf dabei nicht blockieren (eigener Task/Queue).
- [ ] **Station offline vom Hub:** Hub stoppen. Zeigt das OLED einen klaren Fehler, und läuft die Station nach dem Hub-Start ohne Neustart weiter?
- [ ] **Taster OK/Abbruch:** Entprellung, langer Druck (z. B. Tara) wenn gewünscht.

## Tablet an der Station

- [ ] Einmal `http://<hub>:3000/station?t=<STATION_TOKEN>` öffnen. Danach ohne Login (Cookie 1 Jahr).
- [ ] **Wake Lock:** Bleibt der Bildschirm an? Wake Lock gibt es nur über HTTPS oder localhost. Über http im LAN greift er im Browser oft nicht, dann im Tablet „Bildschirm nie aus“ bzw. einen Kiosk-Browser einstellen (z. B. Fully Kiosk).
- [ ] **SSE über WLAN:** Verbindung nach Standby oder WLAN-Wechsel wieder da? Oben rechts wird „Hub“ grün.
- [ ] Querformat, keine Scrollbalken bei der tatsächlichen Auflösung.

## Handy

- [ ] **Kamera-Scan** in `/einlagern` geht nur über HTTPS (BarcodeDetector). Im LAN per http bleibt die Eingabe der Nummer, z. B. „123“.
- [ ] Links aus dem ERP (`/picken/{id}`, `/zeigen?sku=`) öffnen den Hub im Heimnetz. `HUB_URL` in den ERP-Einstellungen inkl. Port eintragen.

## Netz und Unraid

- [ ] **DNS:** `lager.lan`, `lager.home.arpa` oder `lager.local` von Handy, Tablet und PC auflösbar? Bei `.local` auf Android ggf. die mDNS-Variante nutzen (`docker-compose.mdns.yml`).
- [ ] **Port 80 vs. 3000** passend zu `HUB_URL` im ERP.
- [ ] **Keine Portweiterleitung** für 3000 und 1883 im Router.
- [ ] **ESP32 im WLAN:** 2,4 GHz, feste IP oder DHCP-Reservierung, stabiler Empfang am Regal (Metallregal schirmt ab).
- [ ] **Backup:** `/mnt/user/appdata/lager-hub/lager.db` ins Unraid-Backup (z. B. Appdata Backup) aufnehmen.

## ERP

- [ ] WP-Benutzer `lagerhub` mit genau `lw16_lager_sync`, Anwendungspasswort in der `.env`.
- [ ] `/sync` → „Jetzt synchronisieren“: API 1.0 erkannt, Artikel geladen.
- [ ] Erster echter Pick: Buchungen `kommission` mit `order_id` landen im ERP, der WooCommerce-Bestand bleibt unverändert, die Pickliste wird `fertig`.
- [ ] Etiketten: Job erscheint in der Druckwarteschlange, Format und QR passen auf DK-11201.
