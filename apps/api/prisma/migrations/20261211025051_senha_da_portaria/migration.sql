-- CreateTable
CREATE TABLE "gatehouse_passwords" (
    "user_id" UUID NOT NULL,
    "condominium_id" UUID NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "definida_por" UUID NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gatehouse_passwords_pkey" PRIMARY KEY ("user_id","condominium_id")
);

-- AddForeignKey
ALTER TABLE "gatehouse_passwords" ADD CONSTRAINT "gatehouse_passwords_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gatehouse_passwords" ADD CONSTRAINT "gatehouse_passwords_condominium_id_fkey" FOREIGN KEY ("condominium_id") REFERENCES "condominiums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Isolamento entre condomínios: a mesma regra das outras tabelas do condomínio.
ALTER TABLE "gatehouse_passwords" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gatehouse_passwords" FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON "gatehouse_passwords"
  USING (sg_pode_ver(condominium_id)) WITH CHECK (sg_pode_ver(condominium_id));
