-- CreateEnum
CREATE TYPE "SituacaoDoPedido" AS ENUM ('PENDENTE', 'APROVADO', 'RECUSADO');

-- AlterTable
ALTER TABLE "condominiums" ADD COLUMN     "codigo_de_entrada" TEXT,
ADD COLUMN     "codigo_gerado_em" TIMESTAMPTZ(3),
ADD COLUMN     "pedidos_abertos" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "units" ADD COLUMN     "limite_de_veiculos" INTEGER;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "codigo_de_email_expira_em" TIMESTAMPTZ(3),
ADD COLUMN     "codigo_de_email_hash" TEXT,
ADD COLUMN     "email_confirmado_em" TIMESTAMPTZ(3),
ADD COLUMN     "termos_aceitos_em" TIMESTAMPTZ(3),
ADD COLUMN     "termos_aceitos_versao" TEXT;

-- CreateTable
CREATE TABLE "membership_requests" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "tipo" "TipoDeMorador" NOT NULL DEFAULT 'TITULAR',
    "situacao" "SituacaoDoPedido" NOT NULL DEFAULT 'PENDENTE',
    "motivo" TEXT,
    "decidido_por" UUID,
    "decidido_em" TIMESTAMPTZ(3),
    "approved_unit_id" UUID,
    "ip" TEXT,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "membership_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "membership_requests_condominium_id_situacao_criado_em_idx" ON "membership_requests"("condominium_id", "situacao", "criado_em");

-- CreateIndex
CREATE INDEX "membership_requests_user_id_idx" ON "membership_requests"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "condominiums_codigo_de_entrada_key" ON "condominiums"("codigo_de_entrada");

-- AddForeignKey
ALTER TABLE "membership_requests" ADD CONSTRAINT "membership_requests_condominium_id_fkey" FOREIGN KEY ("condominium_id") REFERENCES "condominiums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_requests" ADD CONSTRAINT "membership_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_requests" ADD CONSTRAINT "membership_requests_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Isolamento entre condomínios: a mesma regra das outras tabelas do condomínio.
-- FORCE vale também para o dono da tabela, então nem o usuário da aplicação
-- escapa. Sem contexto de condomínio, a consulta devolve zero linhas — falha
-- fechada, sem erro.
ALTER TABLE "membership_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "membership_requests"
  USING (sg_pode_ver(condominium_id)) WITH CHECK (sg_pode_ver(condominium_id));

-- UM pedido pendente por pessoa em cada condomínio.
--
-- O índice é PARCIAL (só sobre PENDENTE) de propósito: a pessoa que foi recusada
-- precisa poder pedir de novo depois de corrigir o apartamento, e quem mudou de
-- condomínio precisa poder pedir no novo. O que não pode é acumular pendências.
--
-- Isto está no BANCO, e não só na API, porque dois toques no botão em telas
-- abertas ao mesmo tempo chegariam como dois pedidos simultâneos — e a checagem
-- "já existe pendente?" na aplicação passaria nas duas.
CREATE UNIQUE INDEX "membership_requests_um_pendente_por_pessoa"
  ON "membership_requests" ("condominium_id", "user_id")
  WHERE "situacao" = 'PENDENTE';

-- Contas que já existem foram criadas pela gestão ou pelo seed: quem criou já
-- conhecia a pessoa, então o endereço conta como confirmado. Sem isto, todo
-- mundo que já usa o sistema seria tratado como não confirmado.
UPDATE "users" SET "email_confirmado_em" = "criado_em" WHERE "email_confirmado_em" IS NULL;
