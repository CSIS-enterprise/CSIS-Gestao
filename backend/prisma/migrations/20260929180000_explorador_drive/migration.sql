-- AlterTable
ALTER TABLE "Arquivo" ADD COLUMN     "descricao" TEXT,
ADD COLUMN     "excluido_em" TIMESTAMP(3),
ADD COLUMN     "excluido_por_id" TEXT,
ADD COLUMN     "modificado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "modificado_por" TEXT,
ADD COLUMN     "versao" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Documento" ADD COLUMN     "excluido_em" TIMESTAMP(3),
ADD COLUMN     "excluido_por_id" TEXT;

-- AlterTable
ALTER TABLE "Pasta" ADD COLUMN     "cor" TEXT,
ADD COLUMN     "descricao" TEXT,
ADD COLUMN     "excluido_em" TIMESTAMP(3),
ADD COLUMN     "excluido_por_id" TEXT;

-- CreateTable
CREATE TABLE "VersaoArquivo" (
    "id" TEXT NOT NULL,
    "arquivo_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "caminho" TEXT NOT NULL,
    "hash_sha256" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "tipo_mime" TEXT NOT NULL,
    "enviado_por" TEXT NOT NULL,
    "enviado_em" TIMESTAMP(3) NOT NULL,
    "substituida_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VersaoArquivo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VersaoArquivo_arquivo_id_numero_key" ON "VersaoArquivo"("arquivo_id", "numero");

-- AddForeignKey
ALTER TABLE "VersaoArquivo" ADD CONSTRAINT "VersaoArquivo_arquivo_id_fkey" FOREIGN KEY ("arquivo_id") REFERENCES "Arquivo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

