-- AlterTable
ALTER TABLE "User" ADD COLUMN "notesKeyHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_notesKeyHash_key" ON "User"("notesKeyHash");
