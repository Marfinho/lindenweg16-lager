-- CreateTable
CREATE TABLE "Boden" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sektion" TEXT NOT NULL,
    "ebene" INTEGER NOT NULL,
    "laengeMm" INTEGER NOT NULL,
    "hoeheMm" INTEGER NOT NULL,
    "tiefeMm" INTEGER NOT NULL,
    "zone" TEXT,
    "ledKette" TEXT NOT NULL,
    "ledStart" INTEGER NOT NULL,
    "ledAnzahl" INTEGER NOT NULL,
    "offsetMm" INTEGER NOT NULL DEFAULT 0,
    "richtung" INTEGER NOT NULL DEFAULT 1
);

-- CreateTable
CREATE TABLE "BehaelterTyp" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "breiteMm" INTEGER NOT NULL,
    "hoeheMm" INTEGER NOT NULL,
    "tiefeMm" INTEGER NOT NULL,
    "drehbar" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "Behaelter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "typId" INTEGER,
    "breiteMm" INTEGER,
    "hoeheMm" INTEGER,
    "tiefeMm" INTEGER,
    "drehbar" BOOLEAN,
    "gedreht" BOOLEAN NOT NULL DEFAULT false,
    "taraG" REAL,
    "bodenId" TEXT,
    "startMm" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'neu',
    "reserviertBis" DATETIME,
    "reserviertBodenId" TEXT,
    "reserviertStartMm" INTEGER,
    "reserviertGedreht" BOOLEAN,
    "angelegt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "geaendert" DATETIME NOT NULL,
    CONSTRAINT "Behaelter_typId_fkey" FOREIGN KEY ("typId") REFERENCES "BehaelterTyp" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Behaelter_bodenId_fkey" FOREIGN KEY ("bodenId") REFERENCES "Boden" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Inhalt" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "behaelterId" TEXT NOT NULL,
    "artikelId" INTEGER NOT NULL,
    "menge" INTEGER NOT NULL DEFAULT 0,
    "stueckgewichtG" REAL,
    "referenzN" INTEGER,
    CONSTRAINT "Inhalt_behaelterId_fkey" FOREIGN KEY ("behaelterId") REFERENCES "Behaelter" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Inhalt_artikelId_fkey" FOREIGN KEY ("artikelId") REFERENCES "Artikel" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Zaehlung" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "behaelterId" TEXT NOT NULL,
    "artikelId" INTEGER NOT NULL,
    "zeit" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mengeVorher" INTEGER NOT NULL,
    "mengeNachher" INTEGER NOT NULL,
    "quelle" TEXT NOT NULL,
    CONSTRAINT "Zaehlung_behaelterId_fkey" FOREIGN KEY ("behaelterId") REFERENCES "Behaelter" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Artikel" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "typ" TEXT NOT NULL,
    "lagergefuehrt" BOOLEAN NOT NULL DEFAULT true,
    "aktiv" BOOLEAN NOT NULL DEFAULT true,
    "zone" TEXT,
    "setKomponenten" TEXT,
    "aktualisiert" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Buchung" (
    "uuid" TEXT NOT NULL PRIMARY KEY,
    "zeit" DATETIME NOT NULL,
    "artikelId" INTEGER NOT NULL,
    "mengeDelta" INTEGER NOT NULL,
    "art" TEXT NOT NULL,
    "behaelterId" TEXT,
    "picklisteId" INTEGER,
    "orderId" INTEGER,
    "quelle" TEXT NOT NULL,
    "gesendetAm" DATETIME,
    "fehlerCode" TEXT,
    "fehlerText" TEXT
);

-- CreateTable
CREATE TABLE "Pickliste" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "typ" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "etag" TEXT,
    "bestellungen" TEXT NOT NULL,
    "erstellt" DATETIME NOT NULL,
    "geaendert" DATETIME NOT NULL,
    "geholtAm" DATETIME NOT NULL,
    "gestartetAm" DATETIME,
    "abgeschlossenAm" DATETIME,
    "ergebnisGesendet" DATETIME,
    "statusAusstehend" TEXT,
    "aktiverSchrittId" INTEGER
);

-- CreateTable
CREATE TABLE "PickPosition" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "picklisteId" INTEGER NOT NULL,
    "artikelId" INTEGER NOT NULL,
    "sku" TEXT NOT NULL,
    "bezeichnung" TEXT NOT NULL,
    "mengeSoll" INTEGER NOT NULL,
    "herkunft" TEXT NOT NULL,
    CONSTRAINT "PickPosition_picklisteId_fkey" FOREIGN KEY ("picklisteId") REFERENCES "Pickliste" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PickSchritt" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "positionId" INTEGER NOT NULL,
    "behaelterId" TEXT,
    "reihenfolge" INTEGER NOT NULL,
    "mengeSoll" INTEGER NOT NULL,
    "mengeIst" INTEGER,
    "status" TEXT NOT NULL,
    "quelle" TEXT,
    CONSTRAINT "PickSchritt_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "PickPosition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OrtGeaendert" (
    "artikelId" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "seit" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SyncStatus" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "etagArtikel" TEXT,
    "seitArtikel" TEXT,
    "etagPicklisten" TEXT,
    "letzterPull" DATETIME,
    "letzterPush" DATETIME,
    "letzterErfolg" DATETIME,
    "letzterFehler" TEXT,
    "letzterFehlerAm" DATETIME,
    "fehlerZahl" INTEGER NOT NULL DEFAULT 0,
    "naechsterVersuch" DATETIME,
    "apiVersion" TEXT,
    "apiGesperrt" BOOLEAN NOT NULL DEFAULT false,
    "pickFallbackAn" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "Zaehler" (
    "name" TEXT NOT NULL PRIMARY KEY,
    "wert" INTEGER NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "BehaelterTyp_name_key" ON "BehaelterTyp"("name");

-- CreateIndex
CREATE INDEX "Behaelter_bodenId_idx" ON "Behaelter"("bodenId");

-- CreateIndex
CREATE INDEX "Behaelter_status_idx" ON "Behaelter"("status");

-- CreateIndex
CREATE INDEX "Inhalt_artikelId_idx" ON "Inhalt"("artikelId");

-- CreateIndex
CREATE UNIQUE INDEX "Inhalt_behaelterId_artikelId_key" ON "Inhalt"("behaelterId", "artikelId");

-- CreateIndex
CREATE INDEX "Zaehlung_behaelterId_zeit_idx" ON "Zaehlung"("behaelterId", "zeit");

-- CreateIndex
CREATE UNIQUE INDEX "Artikel_sku_key" ON "Artikel"("sku");

-- CreateIndex
CREATE INDEX "Buchung_gesendetAm_fehlerCode_idx" ON "Buchung"("gesendetAm", "fehlerCode");

-- CreateIndex
CREATE INDEX "PickSchritt_behaelterId_status_idx" ON "PickSchritt"("behaelterId", "status");
