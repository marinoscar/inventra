-- AlterTable
ALTER TABLE "evidence" ADD COLUMN     "auto_focus" JSONB,
ADD COLUMN     "backdrop" VARCHAR(5),
ADD COLUMN     "color" VARCHAR(7),
ADD COLUMN     "focus" JSONB,
ADD COLUMN     "focus_source" VARCHAR(6),
ADD COLUMN     "height" INTEGER,
ADD COLUMN     "preview_state" VARCHAR(7) NOT NULL DEFAULT 'none',
ADD COLUMN     "previews" JSONB,
ADD COLUMN     "width" INTEGER;

ALTER TABLE "evidence" ADD CONSTRAINT "evidence_preview_state_check" CHECK ("preview_state" IN ('pending', 'ready', 'failed', 'none'));
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_focus_source_check" CHECK ("focus_source" IN ('person', 'ai', 'auto'));
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_backdrop_check" CHECK ("backdrop" IN ('photo', 'white'));
