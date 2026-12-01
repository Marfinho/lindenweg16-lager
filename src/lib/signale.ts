import { EventEmitter } from "node:events";
import { einmal } from "./einmal";

/**
 * Lose Kopplung zwischen Fachlogik und Hintergrund-Worker (vermeidet Import-Zyklen).
 * "push": ein Push ans ERP soll in `ms` Millisekunden laufen (Debounce).
 */
export const signale = () => einmal("signale", () => new EventEmitter());

export function pushAnstossen(ms: number) {
  signale().emit("push", ms);
}
