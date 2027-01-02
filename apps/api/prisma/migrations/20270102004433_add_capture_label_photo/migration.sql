-- AlterTable
ALTER TABLE "capture_photos" ADD COLUMN     "is_label" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN     "label_photo_id" UUID,
ADD COLUMN     "label_reading" VARCHAR(10);
