import { IsNumber, IsOptional, Max, Min } from 'class-validator';

export class UpdateTvaDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  amount?: number;
}
