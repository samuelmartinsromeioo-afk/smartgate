-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "chave_auth" TEXT,
ADD COLUMN     "chave_p256dh" TEXT,
ADD COLUMN     "falhas" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "empurrada_em" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "notifications_empurrada_em_criada_em_idx" ON "notifications"("empurrada_em", "criada_em");
