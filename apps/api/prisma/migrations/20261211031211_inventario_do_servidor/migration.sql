-- AlterTable
ALTER TABLE "local_servers" ADD COLUMN     "inventario" JSONB,
ADD COLUMN     "inventario_em" TIMESTAMPTZ(3);
