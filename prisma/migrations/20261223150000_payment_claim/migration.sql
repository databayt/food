-- A guest who sent MoMo to the merchant code says so; a person then finds the money or not.
ALTER TABLE "payments" ADD COLUMN     "claimDeniedAt" TIMESTAMP(3),
ADD COLUMN     "claimedAt" TIMESTAMP(3),
ADD COLUMN     "claimedReference" TEXT;
