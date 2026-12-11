-- AlterTable
ALTER TABLE "visitor_authorizations" ADD COLUMN     "avisado_do_vencimento_em" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plataforma" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimo_uso_em" TIMESTAMPTZ(3),

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devices_token_key" ON "devices"("token");

-- CreateIndex
CREATE INDEX "devices_user_id_idx" ON "devices"("user_id");

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- `devices` é por USUÁRIO, não por condomínio: um morador pode ter unidade em
-- dois condomínios e o mesmo celular. Por isso ela não entra no RLS por
-- condomínio; o acesso é sempre pelo próprio usuário autenticado.
