import { copyFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

// Eigene DB-Datei pro Testdatei, bevor irgendein Modul den Prisma-Client erzeugt.
const ziel = path.resolve("tests/.tmp", `t-${randomUUID()}.db`);
copyFileSync(path.resolve("tests/.tmp/vorlage.db"), ziel);
process.env.DATABASE_URL = `file:${ziel}`;
process.env.LAGER_TEST = "1";
