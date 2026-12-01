import { execSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

/** Einmal eine leere, migrierte Vorlagen-DB bauen. Jede Testdatei kopiert sie (tests/setup.ts). */
export default function setup() {
  const dir = path.resolve("tests/.tmp");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: `file:${path.join(dir, "vorlage.db")}` },
    stdio: "pipe",
  });
}
