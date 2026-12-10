-- CreateEnum
CREATE TYPE "SituacaoDaUnidade" AS ENUM ('ATIVA', 'INATIVA');

-- CreateEnum
CREATE TYPE "TipoDeMorador" AS ENUM ('TITULAR', 'DEPENDENTE');

-- CreateEnum
CREATE TYPE "SituacaoDoMorador" AS ENUM ('ATIVO', 'INATIVO');

-- CreateEnum
CREATE TYPE "SituacaoDoVeiculo" AS ENUM ('PENDENTE', 'ATIVO', 'INATIVO', 'REMOVIDO');

-- CreateEnum
CREATE TYPE "CategoriaDeVeiculo" AS ENUM ('CARRO', 'MOTO', 'UTILITARIO', 'CAMINHAO', 'ONIBUS');

-- CreateEnum
CREATE TYPE "Sentido" AS ENUM ('ENTRADA', 'SAIDA');

-- CreateTable
CREATE TABLE "units" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "bloco" TEXT NOT NULL DEFAULT '',
    "numero" TEXT NOT NULL,
    "situacao" "SituacaoDaUnidade" NOT NULL DEFAULT 'ATIVA',
    "observacoes" TEXT,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "residents" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "tipo" "TipoDeMorador" NOT NULL DEFAULT 'TITULAR',
    "situacao" "SituacaoDoMorador" NOT NULL DEFAULT 'ATIVO',
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "residents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "placa_cifrada" TEXT NOT NULL,
    "placa_hash" TEXT NOT NULL,
    "marca" TEXT,
    "modelo" TEXT,
    "cor" TEXT,
    "categoria" "CategoriaDeVeiculo" NOT NULL DEFAULT 'CARRO',
    "situacao" "SituacaoDoVeiculo" NOT NULL DEFAULT 'PENDENTE',
    "bloqueado_ate" TIMESTAMPTZ(3),
    "bloqueio_permanente" BOOLEAN NOT NULL DEFAULT false,
    "motivo_do_bloqueio" TEXT,
    "horarios" JSONB NOT NULL DEFAULT '[]',
    "observacoes" TEXT,
    "solicitado_por" UUID,
    "aprovado_por" UUID,
    "aprovado_em" TIMESTAMPTZ(3),
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_residents" (
    "vehicle_id" UUID NOT NULL,
    "resident_id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,

    CONSTRAINT "vehicle_residents_pkey" PRIMARY KEY ("vehicle_id","resident_id")
);

-- CreateTable
CREATE TABLE "vehicle_alerts" (
    "vehicle_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,

    CONSTRAINT "vehicle_alerts_pkey" PRIMARY KEY ("vehicle_id","user_id")
);

-- CreateTable
CREATE TABLE "visitor_authorizations" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "criado_por" UUID NOT NULL,
    "nome_cifrado" TEXT,
    "placa_cifrada" TEXT,
    "placa_hash" TEXT,
    "cor" TEXT,
    "marca" TEXT,
    "modelo" TEXT,
    "categoria" "CategoriaDeVeiculo" NOT NULL DEFAULT 'CARRO',
    "de" TIMESTAMPTZ(3) NOT NULL,
    "ate" TIMESTAMPTZ(3) NOT NULL,
    "cancelada_em" TIMESTAMPTZ(3),
    "cancelada_por" UUID,
    "avisar_morador" BOOLEAN NOT NULL DEFAULT true,
    "versao_do_pacote" INTEGER NOT NULL,
    "entregue_em" TIMESTAMPTZ(3),
    "anonimizada_em" TIMESTAMPTZ(3),
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visitor_authorizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emergency_requests" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "unit_id" UUID,
    "acionada_por" UUID NOT NULL,
    "tipo" TEXT NOT NULL DEFAULT 'GERAL',
    "de" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ate" TIMESTAMPTZ(3) NOT NULL,
    "encerrada_em" TIMESTAMPTZ(3),
    "encerrada_por" UUID,
    "observacao" TEXT,

    CONSTRAINT "emergency_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gates" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "sentido" "Sentido" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_events" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "local_server_id" UUID NOT NULL,
    "gate_id" UUID,
    "sentido" "Sentido" NOT NULL,
    "ocorrido_em" TIMESTAMPTZ(3) NOT NULL,
    "placa_cifrada" TEXT,
    "placa_hash" TEXT,
    "confianca" DOUBLE PRECISION,
    "cor_lida" TEXT,
    "categoria_lida" "CategoriaDeVeiculo",
    "tipo" TEXT NOT NULL,
    "acao" TEXT NOT NULL,
    "motivos" JSONB NOT NULL,
    "unit_id" UUID,
    "authorization_id" UUID,
    "versao_do_pacote" INTEGER NOT NULL,
    "recebido_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "tipo" TEXT NOT NULL,
    "prioridade" TEXT NOT NULL DEFAULT 'NORMAL',
    "titulo" TEXT NOT NULL,
    "corpo" TEXT NOT NULL,
    "dados" JSONB NOT NULL DEFAULT '{}',
    "criada_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lida_em" TIMESTAMPTZ(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "units_condominium_id_bloco_numero_key" ON "units"("condominium_id", "bloco", "numero");

-- CreateIndex
CREATE INDEX "residents_condominium_id_unit_id_idx" ON "residents"("condominium_id", "unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "residents_user_id_unit_id_key" ON "residents"("user_id", "unit_id");

-- CreateIndex
CREATE INDEX "vehicles_condominium_id_placa_hash_idx" ON "vehicles"("condominium_id", "placa_hash");

-- CreateIndex
CREATE INDEX "vehicles_unit_id_idx" ON "vehicles"("unit_id");

-- CreateIndex
CREATE INDEX "visitor_authorizations_condominium_id_ate_idx" ON "visitor_authorizations"("condominium_id", "ate");

-- CreateIndex
CREATE INDEX "visitor_authorizations_condominium_id_placa_hash_idx" ON "visitor_authorizations"("condominium_id", "placa_hash");

-- CreateIndex
CREATE INDEX "visitor_authorizations_unit_id_ate_idx" ON "visitor_authorizations"("unit_id", "ate");

-- CreateIndex
CREATE INDEX "emergency_requests_condominium_id_ate_idx" ON "emergency_requests"("condominium_id", "ate");

-- CreateIndex
CREATE INDEX "emergency_requests_unit_id_de_idx" ON "emergency_requests"("unit_id", "de");

-- CreateIndex
CREATE INDEX "access_events_condominium_id_ocorrido_em_idx" ON "access_events"("condominium_id", "ocorrido_em");

-- CreateIndex
CREATE INDEX "access_events_condominium_id_placa_hash_ocorrido_em_idx" ON "access_events"("condominium_id", "placa_hash", "ocorrido_em");

-- CreateIndex
CREATE INDEX "access_events_unit_id_ocorrido_em_idx" ON "access_events"("unit_id", "ocorrido_em");

-- CreateIndex
CREATE INDEX "notifications_user_id_criada_em_idx" ON "notifications"("user_id", "criada_em");

-- CreateIndex
CREATE INDEX "notifications_condominium_id_criada_em_idx" ON "notifications"("condominium_id", "criada_em");

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_condominium_id_fkey" FOREIGN KEY ("condominium_id") REFERENCES "condominiums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residents" ADD CONSTRAINT "residents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residents" ADD CONSTRAINT "residents_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_residents" ADD CONSTRAINT "vehicle_residents_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_residents" ADD CONSTRAINT "vehicle_residents_resident_id_fkey" FOREIGN KEY ("resident_id") REFERENCES "residents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_alerts" ADD CONSTRAINT "vehicle_alerts_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_authorizations" ADD CONSTRAINT "visitor_authorizations_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gates" ADD CONSTRAINT "gates_condominium_id_fkey" FOREIGN KEY ("condominium_id") REFERENCES "condominiums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
