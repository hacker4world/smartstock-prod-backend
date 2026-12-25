import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateAiDocumentDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Le nom du document ne peut pas être vide' })
  @MaxLength(255, {
    message: 'Le nom du document ne doit pas dépasser 255 caractères',
  })
  name?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({
    message: 'La description du document ne peut pas être vide',
  })
  @MaxLength(2000, {
    message: 'La description ne doit pas dépasser 2000 caractères',
  })
  description?: string;
}
