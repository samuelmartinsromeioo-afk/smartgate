-- CreateTable
CREATE TABLE "password_resets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "usado_em" TIMESTAMPTZ(3),
    "ip" TEXT,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "password_resets_token_hash_key" ON "password_resets"("token_hash");

-- CreateIndex
CREATE INDEX "password_resets_user_id_criado_em_idx" ON "password_resets"("user_id", "criado_em");

-- AddForeignKey
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- `password_resets` é por USUÁRIO, não por condomínio, como `devices` e
-- `sessions`: a pessoa pode ter papel em mais de um condomínio e a conta é uma
-- só. Por isso a tabela fica fora do RLS por condomínio; o acesso nunca vem de
-- uma sessão de condomínio, e sim de uma rota pública que só sabe casar o HASH
-- do token. O token em texto claro existe uma única vez, dentro do e-mail.
