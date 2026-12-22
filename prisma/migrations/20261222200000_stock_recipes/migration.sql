-- CreateEnum
CREATE TYPE "StockUnit" AS ENUM ('G', 'ML', 'PIECE');

-- CreateEnum
CREATE TYPE "StockCategory" AS ENUM ('INGREDIENT', 'RAW_MATERIAL', 'FINISHED', 'PACKAGING', 'CONSUMABLE');

-- CreateEnum
CREATE TYPE "StockEvent" AS ENUM ('CONFIRMED', 'PREPARING', 'COMPLETED');

-- CreateEnum
CREATE TYPE "StockMovementKind" AS ENUM ('PURCHASE', 'SALE', 'SALE_RETURN', 'WASTE', 'EXPIRED', 'TRANSFER', 'COUNT', 'SUPPLIER_RETURN');

-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN     "availableDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "availableFrom" INTEGER,
ADD COLUMN     "availableTo" INTEGER,
ADD COLUMN     "ignoreStock" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pausedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "stockAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "stockAutoHide" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "stockDeductAt" "StockEvent",
ADD COLUMN     "stockStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_items" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "category" "StockCategory" NOT NULL DEFAULT 'INGREDIENT',
    "unit" "StockUnit" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "avgCost" DECIMAL(14,4),
    "minStock" DECIMAL(14,3),
    "maxStock" DECIMAL(14,3),
    "reorderAt" DECIMAL(14,3),
    "supplierId" TEXT,
    "location" TEXT,
    "countedAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_lines" (
    "id" TEXT NOT NULL,
    "menuItemId" TEXT,
    "modifierOptionId" TEXT,
    "stockItemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "recipe_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_purchases" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "supplierId" TEXT,
    "supplierName" TEXT,
    "reference" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "stockItemId" TEXT NOT NULL,
    "kind" "StockMovementKind" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "counted" DECIMAL(14,3),
    "opening" BOOLEAN NOT NULL DEFAULT false,
    "balanceAfter" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(14,4),
    "paid" INTEGER,
    "expiresOn" DATE,
    "reason" TEXT,
    "purchaseId" TEXT,
    "orderId" TEXT,
    "orderItemId" TEXT,
    "idempotencyKey" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_sku_key" ON "stock_items"("sku");

-- CreateIndex
CREATE INDEX "stock_items_isActive_name_idx" ON "stock_items"("isActive", "name");

-- CreateIndex
CREATE INDEX "recipe_lines_stockItemId_idx" ON "recipe_lines"("stockItemId");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_lines_menuItemId_stockItemId_key" ON "recipe_lines"("menuItemId", "stockItemId");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_lines_modifierOptionId_stockItemId_key" ON "recipe_lines"("modifierOptionId", "stockItemId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_purchases_idempotencyKey_key" ON "stock_purchases"("idempotencyKey");

-- CreateIndex
CREATE INDEX "stock_purchases_createdAt_idx" ON "stock_purchases"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_idempotencyKey_key" ON "stock_movements"("idempotencyKey");

-- CreateIndex
CREATE INDEX "stock_movements_stockItemId_createdAt_idx" ON "stock_movements"("stockItemId", "createdAt");

-- CreateIndex
CREATE INDEX "stock_movements_kind_createdAt_idx" ON "stock_movements"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "stock_movements_orderId_idx" ON "stock_movements"("orderId");

-- CreateIndex
CREATE INDEX "stock_movements_purchaseId_idx" ON "stock_movements"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_orderItemId_stockItemId_kind_key" ON "stock_movements"("orderItemId", "stockItemId", "kind");

-- AddForeignKey
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_lines" ADD CONSTRAINT "recipe_lines_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_lines" ADD CONSTRAINT "recipe_lines_modifierOptionId_fkey" FOREIGN KEY ("modifierOptionId") REFERENCES "modifier_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_lines" ADD CONSTRAINT "recipe_lines_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_purchases" ADD CONSTRAINT "stock_purchases_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "stock_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules the app relies on ---------------------------------------------------

ALTER TABLE "recipe_lines" ADD CONSTRAINT "recipe_lines_one_owner" CHECK (num_nonnulls("menuItemId", "modifierOptionId") = 1),
  ADD CONSTRAINT "recipe_lines_quantity" CHECK ("quantity" > 0);

ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_direction" CHECK (
  CASE "kind"
    WHEN 'PURCHASE' THEN "quantity" > 0
    WHEN 'SALE_RETURN' THEN "quantity" > 0
    WHEN 'TRANSFER' THEN "quantity" <> 0
    WHEN 'COUNT' THEN "counted" IS NOT NULL AND "counted" >= 0
    ELSE "quantity" < 0
  END
);

-- A movement moves the balance. The stock row is locked first, so two
-- movements at once line up, and a count compares with the true balance.
CREATE FUNCTION "stock_movement_apply"() RETURNS trigger AS $$
DECLARE
  item "stock_items"%ROWTYPE;
  cost NUMERIC;
BEGIN
  SELECT * INTO item FROM "stock_items" WHERE "id" = NEW."stockItemId" FOR UPDATE;
  cost := item."avgCost";
  NEW."opening" := NEW."kind" = 'COUNT' AND item."countedAt" IS NULL;
  IF NEW."kind" = 'COUNT' THEN
    NEW."quantity" := NEW."counted" - item."quantity";
  END IF;
  IF NEW."kind" = 'PURCHASE' THEN
    NEW."unitCost" := NEW."paid" / NEW."quantity";
    -- Moving average. Nothing left (or less) means the old price is gone too.
    IF NEW."unitCost" IS NOT NULL THEN
      cost := CASE WHEN item."quantity" <= 0 OR cost IS NULL THEN NEW."unitCost"
                   ELSE (item."quantity" * cost + NEW."paid") / (item."quantity" + NEW."quantity") END;
    END IF;
  ELSE
    NEW."unitCost" := COALESCE(NEW."unitCost", cost);
  END IF;
  NEW."balanceAfter" := item."quantity" + NEW."quantity";
  UPDATE "stock_items" SET "quantity" = NEW."balanceAfter", "avgCost" = cost,
    "countedAt" = CASE WHEN NEW."kind" = 'COUNT' THEN (now() AT TIME ZONE 'UTC') ELSE "countedAt" END,
    "updatedAt" = (now() AT TIME ZONE 'UTC')
  WHERE "id" = item."id";
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "stock_movement_apply" BEFORE INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_movement_apply"();

CREATE FUNCTION "stock_locked"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "stock_movements_locked" BEFORE UPDATE OR DELETE ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_locked"();
CREATE TRIGGER "stock_purchases_locked" BEFORE UPDATE OR DELETE ON "stock_purchases" FOR EACH ROW EXECUTE FUNCTION "stock_locked"();

-- The balance moves only through a movement (its trigger runs one level deeper).
CREATE FUNCTION "stock_items_balance"() RETURNS trigger AS $$
BEGIN
  IF NEW."quantity" <> OLD."quantity" AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'stock changes only through a movement';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "stock_items_balance" BEFORE UPDATE ON "stock_items" FOR EACH ROW EXECUTE FUNCTION "stock_items_balance"();

-- What each order line uses up by today's recipes: the item plus its options.
-- One row per recipe line, so an order may name a stock item more than once.
CREATE VIEW "order_stock_needs" AS
SELECT i."orderId", i."id" AS "orderItemId", r."stockItemId", r."quantity" * i."quantity" AS "quantity"
FROM "order_items" i JOIN "recipe_lines" r ON r."menuItemId" = i."menuItemId"
UNION ALL
SELECT i."orderId", i."id", r."stockItemId", r."quantity" * i."quantity"
FROM "order_items" i JOIN "order_item_modifiers" m ON m."orderItemId" = i."id" JOIN "recipe_lines" r ON r."modifierOptionId" = m."modifierOptionId";

-- Has an order in this status reached the step the restaurant chose?
CREATE FUNCTION "stock_due"(status "OrderStatus", event "StockEvent") RETURNS boolean AS $$
  SELECT CASE event
    WHEN 'CONFIRMED' THEN status IN ('CONFIRMED', 'PREPARING', 'READY', 'COMPLETED')
    WHEN 'PREPARING' THEN status IN ('PREPARING', 'READY', 'COMPLETED')
    WHEN 'COMPLETED' THEN status = 'COMPLETED'
    ELSE FALSE
  END
$$ LANGUAGE sql IMMUTABLE;

-- Deduct one order, or give its stock back if it was cancelled before the
-- kitchen started. Safe to call any number of times: the order row is locked
-- and "stockAt" is set once.
CREATE FUNCTION "stock_apply"(order_id TEXT) RETURNS void AS $$
DECLARE
  o "orders"%ROWTYPE;
  event "StockEvent";
  started TIMESTAMP(3);
BEGIN
  SELECT * INTO o FROM "orders" WHERE "id" = order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  IF o."status" = 'CANCELLED' THEN
    IF o."stockAt" IS NOT NULL AND o."preparingAt" IS NULL
       AND NOT EXISTS (SELECT 1 FROM "stock_movements" WHERE "orderId" = o."id" AND "kind" = 'SALE_RETURN') THEN
      INSERT INTO "stock_movements" ("id", "stockItemId", "kind", "quantity", "unitCost", "orderId", "orderItemId")
      SELECT gen_random_uuid()::text, "stockItemId", 'SALE_RETURN', -"quantity", "unitCost", "orderId", "orderItemId"
      FROM "stock_movements" WHERE "orderId" = o."id" AND "kind" = 'SALE' ORDER BY "stockItemId";
    END IF;
    RETURN;
  END IF;

  SELECT "stockDeductAt", "stockStartedAt" INTO event, started FROM "restaurants" WHERE "id" = 'default';
  -- Orders from before the switch-on may already be cooked, and the first count covers them.
  IF event IS NULL OR o."placedAt" < started OR o."stockAt" IS NOT NULL OR NOT "stock_due"(o."status", event) THEN RETURN; END IF;

  UPDATE "orders" SET "stockAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = o."id";
  INSERT INTO "stock_movements" ("id", "stockItemId", "kind", "quantity", "orderId", "orderItemId")
  SELECT gen_random_uuid()::text, "stockItemId", 'SALE', -SUM("quantity"), "orderId", "orderItemId"
  FROM "order_stock_needs" WHERE "orderId" = o."id" GROUP BY "stockItemId", "orderId", "orderItemId" ORDER BY "stockItemId";
END;
$$ LANGUAGE plpgsql;

-- Orders are placed and moved in six places in the code. This covers them all.
-- Deferred: it runs at commit, when the order's lines exist. A stock problem
-- never stops a sale; the order stays undeducted and "stock_apply_missed"
-- (cron, every 5 minutes) tries again.
CREATE FUNCTION "orders_stock"() RETURNS trigger AS $$
BEGIN
  PERFORM "stock_apply"(NEW."id");
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'stock not deducted for order %: %', NEW."id", SQLERRM;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SET lock_timeout = '3s';
CREATE CONSTRAINT TRIGGER "orders_stock" AFTER INSERT OR UPDATE OF "status" ON "orders"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "orders_stock"();

CREATE FUNCTION "stock_apply_missed"() RETURNS integer AS $$
DECLARE
  missed RECORD;
  done INTEGER := 0;
BEGIN
  FOR missed IN
    SELECT o."id" FROM "orders" o JOIN "restaurants" r ON r."id" = 'default'
    WHERE o."stockAt" IS NULL AND o."placedAt" >= r."stockStartedAt" AND "stock_due"(o."status", r."stockDeductAt")
    ORDER BY o."placedAt" LIMIT 100
  LOOP
    BEGIN
      PERFORM "stock_apply"(missed."id");
      done := done + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'stock not deducted for order %: %', missed."id", SQLERRM;
    END;
  END LOOP;
  RETURN done;
END;
$$ LANGUAGE plpgsql;
