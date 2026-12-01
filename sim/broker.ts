/** Eingebetteter MQTT-Broker (aedes) für Entwicklung und Simulator. Ersetzt Mosquitto lokal. */
import { createServer, type Server } from "node:net";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const aedesFactory = require("aedes");

export async function brokerStarten(port = Number(process.env.SIM_MQTT_PORT ?? 1883)): Promise<{ server: Server; stop: () => Promise<void> }> {
  const broker = aedesFactory();
  const server = createServer(broker.handle);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, resolve);
  });
  console.log(`[broker] MQTT auf Port ${port}`);
  return {
    server,
    stop: () => new Promise<void>((r) => server.close(() => broker.close(() => r()))),
  };
}

if (require.main === module) {
  brokerStarten().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
