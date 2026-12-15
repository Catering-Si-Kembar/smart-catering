-- CreateEnum
CREATE TYPE "ChatAudience" AS ENUM ('INTERNAL', 'EXTERNAL');

-- AlterTable
ALTER TABLE "chat_sessions"
    ADD COLUMN "audience" "ChatAudience" NOT NULL DEFAULT 'INTERNAL',
    ADD COLUMN "customerId" TEXT,
    ADD COLUMN "customerPhone" TEXT,
    ADD COLUMN "workflowStateJson" JSONB;

-- AlterTable
ALTER TABLE "chat_logs"
    ADD COLUMN "intent" TEXT,
    ADD COLUMN "confidence" DOUBLE PRECISION,
    ADD COLUMN "agentId" TEXT,
    ADD COLUMN "skillsUsed" JSONB,
    ADD COLUMN "deliveryStatus" TEXT,
    ADD COLUMN "inboundMessageId" TEXT;

-- CreateIndex
CREATE INDEX "chat_sessions_customerId_idx" ON "chat_sessions"("customerId");

-- CreateIndex
CREATE INDEX "chat_sessions_audience_channel_userId_idx" ON "chat_sessions"("audience", "channel", "userId");

-- CreateIndex
CREATE INDEX "chat_sessions_audience_channel_whatsappNumber_idx" ON "chat_sessions"("audience", "channel", "whatsappNumber");

-- CreateIndex
CREATE UNIQUE INDEX "chat_logs_inboundMessageId_key" ON "chat_logs"("inboundMessageId");

-- AddForeignKey
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
