-- AlterTable
ALTER TABLE "Boden" ADD COLUMN "hoeheUeberBodenMm" INTEGER;

-- CreateTable
CREATE TABLE "Sektion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reihenfolge" INTEGER NOT NULL DEFAULT 0,
    "breiteMm" INTEGER NOT NULL,
    "tiefeMm" INTEGER NOT NULL,
    "hoeheMm" INTEGER NOT NULL,
    "bodenStaerkeMm" INTEGER NOT NULL DEFAULT 20,
    "obenFreiMm" INTEGER NOT NULL DEFAULT 400
);
