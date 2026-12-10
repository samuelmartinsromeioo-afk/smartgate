-- AlterTable
ALTER TABLE "identidade" ADD COLUMN     "ultima_sincronizacao_em" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "estado_das_placas" (
    "placa" TEXT NOT NULL,
    "ultimo_sentido" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "estado_das_placas_pkey" PRIMARY KEY ("placa")
);

-- CreateIndex
CREATE INDEX "estado_das_placas_tipo_ultimo_sentido_idx" ON "estado_das_placas"("tipo", "ultimo_sentido");
