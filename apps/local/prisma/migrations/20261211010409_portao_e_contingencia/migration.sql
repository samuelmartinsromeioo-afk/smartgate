-- CreateTable
CREATE TABLE "ordens_locais" (
    "id" UUID NOT NULL,
    "placa" TEXT NOT NULL,
    "acao" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "quem" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valido_ate" TIMESTAMPTZ(3) NOT NULL,
    "revogado_em" TIMESTAMPTZ(3),

    CONSTRAINT "ordens_locais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bloqueios_de_portao" (
    "portao_id" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "quem" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bloqueios_de_portao_pkey" PRIMARY KEY ("portao_id")
);

-- CreateTable
CREATE TABLE "relogio" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "maior_visto" TIMESTAMPTZ(3) NOT NULL,
    "suspeito_em" TIMESTAMPTZ(3),

    CONSTRAINT "relogio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ordens_locais_placa_valido_ate_idx" ON "ordens_locais"("placa", "valido_ate");
