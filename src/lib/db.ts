import { PrismaClient } from "@prisma/client";

// Ein Client pro Prozess, auch wenn Next Module mehrfach bündelt.
const g = globalThis as unknown as { __lagerPrisma?: PrismaClient };

export const prisma: PrismaClient = g.__lagerPrisma ?? new PrismaClient();
g.__lagerPrisma = prisma;

/** SQLite für parallele Zugriffe vorbereiten (WAL, Busy-Timeout). */
export async function dbVorbereiten(client: PrismaClient = prisma): Promise<void> {
  await client.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
  await client.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
}
