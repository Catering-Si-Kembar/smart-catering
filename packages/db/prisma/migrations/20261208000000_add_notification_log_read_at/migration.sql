-- AlterTable
ALTER TABLE "notification_logs" ADD COLUMN "readAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "notification_logs_channel_recipient_idx" ON "notification_logs"("channel", "recipient");
