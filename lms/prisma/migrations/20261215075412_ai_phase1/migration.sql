-- AlterTable
ALTER TABLE "AiProposal" ADD COLUMN     "meetingId" INTEGER;

-- AlterTable
ALTER TABLE "AiRun" ADD COLUMN     "feedback" TEXT;

-- AlterTable
ALTER TABLE "Meeting" ADD COLUMN     "rating" TEXT,
ADD COLUMN     "ratingNote" TEXT;

-- CreateIndex
CREATE INDEX "AiProposal_meetingId_idx" ON "AiProposal"("meetingId");
