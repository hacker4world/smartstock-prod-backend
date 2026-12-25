import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class UpdateAiSkillDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Le nom de la compétence ne peut pas être vide' })
  @MaxLength(255, {
    message: 'Le nom de la compétence ne doit pas dépasser 255 caractères',
  })
  name?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({
    message: 'La description de la compétence ne peut pas être vide',
  })
  @MaxLength(2000, {
    message: 'La description ne doit pas dépasser 2000 caractères',
  })
  description?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Le contenu de la compétence ne peut pas être vide' })
  content?: string;

  @IsOptional()
  @IsBoolean({ message: 'Le champ enabled doit être un booléen' })
  enabled?: boolean;
}
