/** Fachlicher Fehler mit Code und HTTP-Status, wird von den API-Routen als JSON ausgegeben. */
export class FachFehler extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public data?: Record<string, unknown>,
  ) {
    super(message);
  }
}
