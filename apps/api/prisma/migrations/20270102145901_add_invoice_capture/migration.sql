-- AlterTable
ALTER TABLE "capture_groups" ADD COLUMN     "part" JSONB,
ADD COLUMN     "result" JSONB;

-- AlterTable
ALTER TABLE "capture_sessions" ADD COLUMN     "invoice" JSONB,
ALTER COLUMN "purpose" SET DATA TYPE VARCHAR(7),
ALTER COLUMN "suggested_purpose" SET DATA TYPE VARCHAR(7);

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN     "line" JSONB;

-- A capture may also be of a receipt or an order (#60); Prisma cannot express CHECK.
ALTER TABLE "capture_sessions" DROP CONSTRAINT "capture_sessions_purpose_check";
ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_purpose_check" CHECK ("purpose" IN ('items', 'place', 'invoice'));
ALTER TABLE "capture_sessions" DROP CONSTRAINT "capture_sessions_suggested_purpose_check";
ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_suggested_purpose_check" CHECK ("suggested_purpose" IN ('items', 'place', 'invoice'));
