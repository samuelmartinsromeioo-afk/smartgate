-- CreateEnum
CREATE TYPE "SituacaoDoCondominio" AS ENUM ('ATIVO', 'SUSPENSO', 'DESATIVADO');

-- CreateEnum
CREATE TYPE "SituacaoDoUsuario" AS ENUM ('ATIVO', 'BLOQUEADO', 'DESATIVADO');

-- CreateEnum
CREATE TYPE "Papel" AS ENUM ('SUPERADMIN', 'SUPORTE', 'ADMIN_CONDOMINIO', 'SINDICO', 'PORTEIRO', 'MORADOR');

-- CreateTable
CREATE TABLE "condominiums" (
    "id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "cnpj" TEXT,
    "fuso" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "situacao" "SituacaoDoCondominio" NOT NULL DEFAULT 'ATIVO',
    "versao_dos_cadastros" INTEGER NOT NULL DEFAULT 1,
    "configuracao" JSONB NOT NULL DEFAULT '{}',
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "condominiums_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "situacao" "SituacaoDoUsuario" NOT NULL DEFAULT 'ATIVO',
    "falhas_de_login" INTEGER NOT NULL DEFAULT 0,
    "bloqueado_ate" TIMESTAMPTZ(3),
    "mfa_segredo" TEXT,
    "mfa_segredo_pendente" TEXT,
    "mfa_ativado_em" TIMESTAMPTZ(3),
    "codigos_de_recuperacao" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "condominium_id" UUID,
    "papel" "Papel" NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "familia" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "criada_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "substituida_em" TIMESTAMPTZ(3),
    "revogada_em" TIMESTAMPTZ(3),
    "motivo_revogacao" TEXT,
    "ip" TEXT,
    "agente" TEXT,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_servers" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "chave_publica" TEXT,
    "inscrito_em" TIMESTAMPTZ(3),
    "revogado_em" TIMESTAMPTZ(3),
    "ultimo_contato_em" TIMESTAMPTZ(3),
    "versao_aplicada" INTEGER NOT NULL DEFAULT 0,
    "versao_do_software" TEXT,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "local_servers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_server_enrollments" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "local_server_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "usado_em" TIMESTAMPTZ(3),
    "criado_por" UUID NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "local_server_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_sync_events" (
    "id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "local_server_id" UUID NOT NULL,
    "tipo" TEXT NOT NULL,
    "ocorrido_em" TIMESTAMPTZ(3) NOT NULL,
    "recebido_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dados" JSONB NOT NULL,

    CONSTRAINT "local_sync_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "condominium_id" UUID,
    "actor_id" UUID,
    "acao" TEXT NOT NULL,
    "entidade" TEXT,
    "entity_id" TEXT,
    "antes" JSONB,
    "depois" JSONB,
    "ip" TEXT,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "user_roles_condominium_id_idx" ON "user_roles"("condominium_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_condominium_id_papel_key" ON "user_roles"("user_id", "condominium_id", "papel");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_revogada_em_idx" ON "sessions"("user_id", "revogada_em");

-- CreateIndex
CREATE INDEX "sessions_familia_idx" ON "sessions"("familia");

-- CreateIndex
CREATE INDEX "local_servers_condominium_id_idx" ON "local_servers"("condominium_id");

-- CreateIndex
CREATE UNIQUE INDEX "local_server_enrollments_token_hash_key" ON "local_server_enrollments"("token_hash");

-- CreateIndex
CREATE INDEX "local_server_enrollments_condominium_id_idx" ON "local_server_enrollments"("condominium_id");

-- CreateIndex
CREATE INDEX "local_sync_events_condominium_id_ocorrido_em_idx" ON "local_sync_events"("condominium_id", "ocorrido_em");

-- CreateIndex
CREATE INDEX "audit_logs_condominium_id_criado_em_idx" ON "audit_logs"("condominium_id", "criado_em");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_criado_em_idx" ON "audit_logs"("actor_id", "criado_em");

-- CreateIndex
CREATE INDEX "audit_logs_acao_criado_em_idx" ON "audit_logs"("acao", "criado_em");

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_condominium_id_fkey" FOREIGN KEY ("condominium_id") REFERENCES "condominiums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_servers" ADD CONSTRAINT "local_servers_condominium_id_fkey" FOREIGN KEY ("condominium_id") REFERENCES "condominiums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_server_enrollments" ADD CONSTRAINT "local_server_enrollments_local_server_id_fkey" FOREIGN KEY ("local_server_id") REFERENCES "local_servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_sync_events" ADD CONSTRAINT "local_sync_events_condominium_id_fkey" FOREIGN KEY ("condominium_id") REFERENCES "condominiums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- Isolamento entre condomínios (Row-Level Security)
-- =============================================================================
-- O contexto vem de duas variáveis da TRANSAÇÃO, definidas pelo BancoService:
--   sg.escopo     = 'plataforma' | 'condominio'
--   sg.condominio = uuid do condomínio (quando escopo = 'condominio')
-- Sem contexto, nenhuma linha aparece e nenhuma escrita passa: falha fechado.
-- FORCE faz a regra valer também para o dono das tabelas (o usuário da API).

CREATE FUNCTION sg_pode_ver(condominio uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('sg.escopo', true), '') = 'plataforma'
      OR (coalesce(current_setting('sg.escopo', true), '') = 'condominio'
          AND condominio IS NOT NULL
          AND condominio = nullif(current_setting('sg.condominio', true), '')::uuid)
$$;

ALTER TABLE "condominiums" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "condominiums" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "condominiums" USING (sg_pode_ver("id")) WITH CHECK (sg_pode_ver("id"));

ALTER TABLE "user_roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_roles" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "user_roles" USING (sg_pode_ver("condominium_id")) WITH CHECK (sg_pode_ver("condominium_id"));

ALTER TABLE "local_servers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "local_servers" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "local_servers" USING (sg_pode_ver("condominium_id")) WITH CHECK (sg_pode_ver("condominium_id"));

ALTER TABLE "local_server_enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "local_server_enrollments" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "local_server_enrollments" USING (sg_pode_ver("condominium_id")) WITH CHECK (sg_pode_ver("condominium_id"));

ALTER TABLE "local_sync_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "local_sync_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "local_sync_events" USING (sg_pode_ver("condominium_id")) WITH CHECK (sg_pode_ver("condominium_id"));

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "audit_logs" USING (sg_pode_ver("condominium_id")) WITH CHECK (sg_pode_ver("condominium_id"));

-- =============================================================================
-- Somente inserção: auditoria e eventos recebidos não se alteram nem se apagam
-- =============================================================================
CREATE FUNCTION sg_somente_insercao() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A tabela % aceita apenas inserção.', TG_TABLE_NAME USING ERRCODE = '42501';
END
$$;

CREATE TRIGGER somente_insercao BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION sg_somente_insercao();
CREATE TRIGGER somente_insercao_truncate BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION sg_somente_insercao();
CREATE TRIGGER somente_insercao BEFORE UPDATE OR DELETE ON "local_sync_events"
  FOR EACH ROW EXECUTE FUNCTION sg_somente_insercao();
CREATE TRIGGER somente_insercao_truncate BEFORE TRUNCATE ON "local_sync_events"
  FOR EACH STATEMENT EXECUTE FUNCTION sg_somente_insercao();

-- Papéis da plataforma não têm condomínio; os demais, obrigatoriamente.
ALTER TABLE "user_roles" ADD CONSTRAINT papel_e_condominio CHECK (
  ("papel" IN ('SUPERADMIN', 'SUPORTE')) = ("condominium_id" IS NULL)
);
