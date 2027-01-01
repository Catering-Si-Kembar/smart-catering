-- DropForeignKey
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_menuId_fkey";

-- AlterTable
ALTER TABLE "order_items" ALTER COLUMN "menuId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_menuId_fkey" FOREIGN KEY ("menuId") REFERENCES "menus"("id") ON DELETE SET NULL ON UPDATE CASCADE;
