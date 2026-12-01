#!/bin/sh
# Passwortdatei aus MQTT_USER/MQTT_PASS erzeugen (bei jedem Start neu), dann Mosquitto starten.
set -e
if [ -z "$MQTT_USER" ] || [ -z "$MQTT_PASS" ]; then
  echo "MQTT_USER und MQTT_PASS müssen gesetzt sein" >&2
  exit 1
fi
mkdir -p /mosquitto/data
rm -f /mosquitto/data/passwd
touch /mosquitto/data/passwd
chmod 0700 /mosquitto/data/passwd
mosquitto_passwd -b /mosquitto/data/passwd "$MQTT_USER" "$MQTT_PASS"
chown -R mosquitto:mosquitto /mosquitto/data
exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
