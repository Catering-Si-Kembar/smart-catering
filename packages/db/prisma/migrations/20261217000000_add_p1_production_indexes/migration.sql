-- P1-7: Production lookup and polling indexes for AI V2, WAHA, Complaints, and Outbox
CREATE INDEX IF NOT EXISTS "users_whatsappNumber_idx" ON "users"("whatsappNumber");
CREATE INDEX IF NOT EXISTS "customers_phone_idx" ON "customers"("phone");
CREATE INDEX IF NOT EXISTS "orders_customerId_idx" ON "orders"("customerId");
CREATE INDEX IF NOT EXISTS "orders_customerPhone_idx" ON "orders"("customerPhone");
CREATE INDEX IF NOT EXISTS "chat_logs_sessionId_createdAt_idx" ON "chat_logs"("sessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "complaint_tickets_customerPhone_idx" ON "complaint_tickets"("customerPhone");
CREATE INDEX IF NOT EXISTS "notification_logs_status_type_createdAt_idx" ON "notification_logs"("status", "type", "createdAt");
