-- CreateTable
CREATE TABLE "SalesRow" (
    "id" SERIAL NOT NULL,
    "month" TEXT NOT NULL,
    "line" INTEGER NOT NULL DEFAULT 0,
    "importId" TEXT,
    "validationId" INTEGER,
    "date" TEXT NOT NULL DEFAULT '',
    "am" TEXT NOT NULL DEFAULT '',
    "entity" TEXT NOT NULL DEFAULT '',
    "tracker" TEXT NOT NULL DEFAULT '',
    "afPrt" TEXT NOT NULL DEFAULT '',
    "offerId" TEXT NOT NULL DEFAULT '',
    "offer" TEXT NOT NULL DEFAULT '',
    "trackingTool" TEXT NOT NULL DEFAULT '',
    "client" TEXT NOT NULL DEFAULT '',
    "publisher" TEXT NOT NULL DEFAULT '',
    "trafficBy" TEXT NOT NULL DEFAULT '',
    "sheetStatus" TEXT NOT NULL DEFAULT '',
    "expectedConv" TEXT NOT NULL DEFAULT '',
    "approvedConv" TEXT NOT NULL DEFAULT '',
    "conv" TEXT NOT NULL DEFAULT '',
    "advPo" TEXT NOT NULL DEFAULT '',
    "pubPo" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT '',
    "advRevenue" TEXT NOT NULL DEFAULT '',
    "pubRevenue" TEXT NOT NULL DEFAULT '',
    "profit" TEXT NOT NULL DEFAULT '',
    "expectedRevenue" TEXT NOT NULL DEFAULT '',
    "approvedRevenue" TEXT NOT NULL DEFAULT '',
    "approvedPubRevenue" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "SalesRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesRow_month_idx" ON "SalesRow"("month");

-- CreateIndex
CREATE INDEX "SalesRow_validationId_idx" ON "SalesRow"("validationId");

-- AddForeignKey
ALTER TABLE "SalesRow" ADD CONSTRAINT "SalesRow_validationId_fkey" FOREIGN KEY ("validationId") REFERENCES "Validation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

