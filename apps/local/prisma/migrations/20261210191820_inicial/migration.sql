-- CreateTable
CREATE TABLE "identidade" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "servidor_local_id" UUID NOT NULL,
    "condominio_id" UUID NOT NULL,
    "api_url" TEXT NOT NULL,
    "chave_publica_da_nuvem" TEXT NOT NULL,
    "inscrito_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "identidade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pacotes_aplicados" (
    "versao" INTEGER NOT NULL,
    "gerado_em" TIMESTAMPTZ(3) NOT NULL,
    "aplicado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cadastros" JSONB NOT NULL,
    "assinatura" TEXT NOT NULL,

    CONSTRAINT "pacotes_aplicados_pkey" PRIMARY KEY ("versao")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" UUID NOT NULL,
    "tipo" TEXT NOT NULL,
    "ocorrido_em" TIMESTAMPTZ(3) NOT NULL,
    "dados" JSONB NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tentativas" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "outbox_criado_em_idx" ON "outbox"("criado_em");
