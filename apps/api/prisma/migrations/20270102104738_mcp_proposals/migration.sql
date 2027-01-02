-- AlterTable
ALTER TABLE "proposed_changes" ADD COLUMN     "via" VARCHAR(8) NOT NULL DEFAULT 'ask',
ALTER COLUMN "conversation_id" DROP NOT NULL,
ALTER COLUMN "message_id" DROP NOT NULL;
