-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'COMPLAINT_ESCALATION';

-- CreateEnum
CREATE TYPE "ComplaintStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ComplaintCategory" AS ENUM ('DELIVERY', 'FOOD_QUALITY', 'PAYMENT', 'GENERAL');

-- CreateTable
CREATE TABLE "complaint_tickets" (
    "id" TEXT NOT NULL,
    "ticketNumber" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "orderId" TEXT,
    "customerId" TEXT,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'WEB',
    "category" "ComplaintCategory" NOT NULL DEFAULT 'GENERAL',
    "summary" TEXT NOT NULL,
    "sentiment" TEXT,
    "needsAttention" BOOLEAN NOT NULL DEFAULT false,
    "status" "ComplaintStatus" NOT NULL DEFAULT 'OPEN',
    "notificationLogId" TEXT,
    "isSynthetic" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "complaint_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "complaint_tickets_ticketNumber_key" ON "complaint_tickets"("ticketNumber");

-- CreateIndex
CREATE UNIQUE INDEX "complaint_tickets_idempotencyKey_key" ON "complaint_tickets"("idempotencyKey");

-- CreateIndex
CREATE INDEX "complaint_tickets_status_idx" ON "complaint_tickets"("status");

-- CreateIndex
CREATE INDEX "complaint_tickets_orderId_idx" ON "complaint_tickets"("orderId");

-- CreateIndex
CREATE INDEX "complaint_tickets_customerId_idx" ON "complaint_tickets"("customerId");

-- CreateIndex
CREATE INDEX "complaint_tickets_isSynthetic_idx" ON "complaint_tickets"("isSynthetic");

-- AddForeignKey
ALTER TABLE "complaint_tickets" ADD CONSTRAINT "complaint_tickets_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_tickets" ADD CONSTRAINT "complaint_tickets_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
