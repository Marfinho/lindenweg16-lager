/** Startet beim Serverstart die Hintergrunddienste (MQTT, Jobs, Sync, mDNS) im Node-Runtime. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.LAGER_TEST) return;
  const { hubStarten } = await import("./lib/hub");
  await hubStarten();
}
