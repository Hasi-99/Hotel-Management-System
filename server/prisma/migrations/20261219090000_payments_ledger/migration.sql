-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('PAYMENT', 'REFUND');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER', 'ONLINE');

-- DropIndex
DROP INDEX "Payment_stripePaymentIntentId_key";

-- AlterTable: the Stripe-only column becomes a generic provider reference.
-- (No payment code existed before this migration, so the table is empty and the NOT NULL column is safe.)
ALTER TABLE "Payment" RENAME COLUMN "stripePaymentIntentId" TO "providerRef";
ALTER TABLE "Payment"
  ALTER COLUMN "providerRef" DROP NOT NULL,
  ALTER COLUMN "currency" DROP DEFAULT,
  ADD COLUMN "type" "PaymentType" NOT NULL DEFAULT 'PAYMENT',
  ADD COLUMN "method" "PaymentMethod" NOT NULL,
  ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "reference" TEXT,
  ADD COLUMN "note" TEXT,
  ADD COLUMN "recordedById" TEXT,
  ADD COLUMN "refundOfId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_providerRef_key" ON "Payment"("provider", "providerRef");

-- CreateIndex
CREATE INDEX "Payment_refundOfId_idx" ON "Payment"("refundOfId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_refundOfId_fkey" FOREIGN KEY ("refundOfId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Safety nets the database enforces whatever the application does.
-- (They cannot be written in schema.prisma, so they live here.)
--  * money amounts are always positive: a refund is a REFUND row, not a negative payment
--  * a row is a refund exactly when it points at the payment it refunds
ALTER TABLE "Payment" ADD CONSTRAINT payment_amount_positive CHECK ("amount" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT payment_refund_links_payment CHECK (("type" = 'REFUND') = ("refundOfId" IS NOT NULL));
