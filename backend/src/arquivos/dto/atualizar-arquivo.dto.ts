import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/// PATCH /arquivos/:id — renomear, mover (pastaId; null = raiz) e descrição.
export class AtualizarArquivoDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  nome?: string;

  @IsOptional()
  @IsString()
  @MaxLength(25000)
  descricao?: string | null;

  @IsOptional()
  @IsString()
  pastaId?: string | null;
}
