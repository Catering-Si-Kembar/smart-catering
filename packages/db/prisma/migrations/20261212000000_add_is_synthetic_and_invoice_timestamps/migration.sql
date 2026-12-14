-- AlterTable
ALTER TABLE "menus" ADD COLUMN     "isSynthetic" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ingredients" ADD COLUMN     "isSynthetic" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "recipe_items" ADD COLUMN     "isSynthetic" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "isSynthetic" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "dpPaidAt" TIMESTAMP(3),
ADD COLUMN     "isSynthetic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paidOffAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "isSynthetic" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "menus_isSynthetic_idx" ON "menus"("isSynthetic");

-- CreateIndex
CREATE INDEX "ingredients_isSynthetic_idx" ON "ingredients"("isSynthetic");

-- CreateIndex
CREATE INDEX "recipe_items_isSynthetic_idx" ON "recipe_items"("isSynthetic");

-- CreateIndex
CREATE INDEX "order_items_isSynthetic_idx" ON "order_items"("isSynthetic");

-- CreateIndex
CREATE INDEX "invoices_isSynthetic_idx" ON "invoices"("isSynthetic");

-- CreateIndex
CREATE INDEX "payments_isSynthetic_idx" ON "payments"("isSynthetic");
