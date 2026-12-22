-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('OPEN', 'CLOSED', 'APPROVED');

-- CreateEnum
CREATE TYPE "CashMovementKind" AS ENUM ('EXPENSE', 'CASH_IN', 'CASH_OUT', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "refundShiftId" TEXT,
ADD COLUMN     "shiftId" TEXT;

-- CreateTable
CREATE TABLE "shifts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "openKey" TEXT,
    "status" "ShiftStatus" NOT NULL DEFAULT 'OPEN',
    "openingCash" INTEGER NOT NULL,
    "openNote" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedCash" INTEGER,
    "countedCash" INTEGER,
    "closeNote" TEXT,
    "closedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "approveNote" TEXT,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "kind" "CashMovementKind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shifts_openKey_key" ON "shifts"("openKey");

-- CreateIndex
CREATE INDEX "shifts_status_openedAt_idx" ON "shifts"("status", "openedAt");

-- CreateIndex
CREATE INDEX "shifts_openedAt_idx" ON "shifts"("openedAt");

-- CreateIndex
CREATE INDEX "cash_movements_shiftId_createdAt_idx" ON "cash_movements"("shiftId", "createdAt");

-- CreateIndex
CREATE INDEX "cash_movements_kind_createdAt_idx" ON "cash_movements"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "payments_shiftId_idx" ON "payments"("shiftId");

-- CreateIndex
CREATE INDEX "payments_refundShiftId_idx" ON "payments"("refundShiftId");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_refundShiftId_fkey" FOREIGN KEY ("refundShiftId") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An approved shift is locked: its money can't change and it can't be deleted.
CREATE FUNCTION "shifts_approved_locked"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'APPROVED' THEN
    RAISE EXCEPTION 'an approved shift is locked';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "shifts_locked"
  BEFORE UPDATE OR DELETE ON "shifts"
  FOR EACH ROW EXECUTE FUNCTION "shifts_approved_locked"();

-- Cash movements are corrected by adding a row, never by editing one.
CREATE FUNCTION "cash_movements_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'cash_movements is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "cash_movements_no_change"
  BEFORE UPDATE OR DELETE ON "cash_movements"
  FOR EACH ROW EXECUTE FUNCTION "cash_movements_append_only"();
