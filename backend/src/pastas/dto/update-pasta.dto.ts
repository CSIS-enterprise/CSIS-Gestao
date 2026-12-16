import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdatePastaDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  nome?: string;

  @IsOptional()
  @IsString()
  pastaPaiId?: string;

  /// Cor da pasta ("Organizar → Cor da pasta" do Drive); null volta ao padrão.
  @IsOptional()
  @Matches(/^#[0-9a-f]{6}$/i, { message: 'Cor deve ser um hex como #e8453c.' })
  cor?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(25000)
  descricao?: string | null;
}
