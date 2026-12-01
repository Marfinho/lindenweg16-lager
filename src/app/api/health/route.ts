import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { ledBus } from "@/lib/mqtt/client";

export const dynamic = "force-dynamic";

/** Healthcheck für Docker: DB erreichbar? Gibt keine Daten preis. */
export async function GET() {
  try {
    await prisma.$queryRawUnsafe("SELECT 1");
    return NextResponse.json({ ok: true, mqtt: ledBus().status.mqttVerbunden });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
