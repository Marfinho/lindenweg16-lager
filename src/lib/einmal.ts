/**
 * Prozessweite Singletons. Next bündelt Route-Handler und instrumentation.ts getrennt,
 * daher liegen gemeinsame Objekte (MQTT, LED-Zustand, Live-Bus, Sync-Worker) auf globalThis.
 */
const speicher = globalThis as unknown as { __lagerHub?: Map<string, unknown> };

export function einmal<T>(schluessel: string, fabrik: () => T): T {
  speicher.__lagerHub ??= new Map();
  if (!speicher.__lagerHub.has(schluessel)) speicher.__lagerHub.set(schluessel, fabrik());
  return speicher.__lagerHub.get(schluessel) as T;
}

/** Nur für Tests: alle Singletons verwerfen. */
export function einmalZuruecksetzen() {
  speicher.__lagerHub = new Map();
}
