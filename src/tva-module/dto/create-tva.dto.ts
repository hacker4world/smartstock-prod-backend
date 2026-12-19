import { IsNumber, Max, Min } from 'class-validator';

export class CreateTvaDto {
  @IsNumber()
  @Min(0)
  @Max(100)
  amount: number;
}
