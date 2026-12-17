-- AlterTable
ALTER TABLE "condominiums" ADD COLUMN     "codigo_expira_em" TIMESTAMPTZ(3),
ADD COLUMN     "codigo_usos_restantes" INTEGER;

