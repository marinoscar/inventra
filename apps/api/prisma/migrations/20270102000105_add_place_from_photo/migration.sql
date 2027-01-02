-- AlterTable
ALTER TABLE "capture_sessions" ADD COLUMN     "place_result" JSONB,
ADD COLUMN     "suggested_purpose" VARCHAR(5);

-- AlterTable
ALTER TABLE "places" ADD COLUMN     "description" VARCHAR(500),
ADD COLUMN     "extra_details" JSONB NOT NULL DEFAULT '[]';

-- By hand: the purposes the API accepts.
ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_suggested_purpose_check" CHECK ("suggested_purpose" IN ('items', 'place'));
