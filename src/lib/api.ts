import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { FachFehler } from "./fehler";

/** Einheitliche Fehlerausgabe im Format der Lager-API: {code, message, data:{status}}. */
export function fehlerAntwort(e: unknown) {
  if (e instanceof FachFehler) {
    return NextResponse.json({ code: e.code, message: e.message, data: { status: e.status, ...e.data } }, { status: e.status });
  }
  if (e instanceof ZodError) {
    const felder = e.issues.map((i) => i.path.join("."));
    return NextResponse.json({ code: "lager_ungueltig", message: "Payload fehlerhaft", data: { status: 400, felder } }, { status: 400 });
  }
  if (e instanceof SyntaxError) {
    return NextResponse.json({ code: "lager_ungueltig", message: "Kein gültiges JSON", data: { status: 400 } }, { status: 400 });
  }
  console.error(e);
  return NextResponse.json({ code: "lager_intern", message: e instanceof Error ? e.message : "Interner Fehler", data: { status: 500 } }, { status: 500 });
}

/** Route-Handler mit Fehlerbehandlung. */
export function api<C = unknown>(fn: (req: Request, ctx: C) => Promise<unknown>) {
  return async (req: Request, ctx: C = {} as C) => {
    try {
      const r = await fn(req, ctx);
      if (r instanceof Response) return r;
      return NextResponse.json(r ?? { ok: true });
    } catch (e) {
      return fehlerAntwort(e);
    }
  };
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  return schema.parse(text ? JSON.parse(text) : {});
}

export type Params<P> = { params: Promise<P> };
