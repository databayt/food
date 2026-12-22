-- AlterTable
ALTER TABLE "customers" ADD COLUMN "email" TEXT,
ADD COLUMN "comments" TEXT,
ADD COLUMN "preferences" TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "invoiceNumber" INTEGER;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN "tendered" INTEGER;

-- Orders placed before today get their number in the order they were placed.
-- One paid after it was already cancelled was never a sale: no invoice.
UPDATE "orders" o SET "invoiceNumber" = n.rn
FROM (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "placedAt", "number") AS rn
  FROM "orders"
  WHERE "placedAt" IS NOT NULL AND NOT ("status" = 'CANCELLED' AND "cancelledAt" IS NOT NULL AND "cancelledAt" <= "placedAt")
) n
WHERE n."id" = o."id";

-- CreateIndex
CREATE UNIQUE INDEX "orders_invoiceNumber_key" ON "orders"("invoiceNumber");

CREATE SEQUENCE "orders_invoice_number_seq" AS INTEGER OWNED BY "orders"."invoiceNumber";
SELECT setval('orders_invoice_number_seq', COALESCE((SELECT MAX("invoiceNumber") FROM "orders"), 0) + 1, false);

-- An order is placed in several places (guest checkout, till, MTN's
-- confirmation, cash instead). Numbering here covers all of them, and the
-- version of the app that is still running while a new one is deployed.
CREATE FUNCTION "orders_invoice"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."invoiceNumber" IS NOT NULL THEN
    IF NEW."invoiceNumber" IS DISTINCT FROM OLD."invoiceNumber" OR NEW."subtotal" <> OLD."subtotal"
       OR NEW."deliveryFee" <> OLD."deliveryFee" OR NEW."total" <> OLD."total" THEN
      RAISE EXCEPTION 'invoice % is issued: its number and amounts cannot change', OLD."invoiceNumber";
    END IF;
  ELSIF NEW."placedAt" IS NOT NULL AND NEW."status" <> 'CANCELLED' THEN
    NEW."invoiceNumber" := nextval('orders_invoice_number_seq');
  ELSE
    NEW."invoiceNumber" := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "orders_invoice" BEFORE INSERT OR UPDATE ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_invoice"();

-- What was sold, and at what price, never changes. (menuItemId may: it is only a link to today's menu.)
CREATE FUNCTION "order_items_snapshot"() RETURNS trigger AS $$
BEGIN
  IF NEW."orderId" <> OLD."orderId" OR NEW."names" <> OLD."names" OR NEW."unitPrice" <> OLD."unitPrice"
     OR NEW."quantity" <> OLD."quantity" OR NEW."modifiersTotal" <> OLD."modifiersTotal" OR NEW."lineTotal" <> OLD."lineTotal" THEN
    RAISE EXCEPTION 'order item % is an order-time snapshot and cannot change', OLD."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "order_items_snapshot" BEFORE UPDATE ON "order_items" FOR EACH ROW EXECUTE FUNCTION "order_items_snapshot"();
