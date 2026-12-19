import { Transform } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { LocationType } from '../enums/location-type.enum';

const toNullableNumber = ({ value }: { value: unknown }) =>
  value === null || value === undefined || value === '' ? null : Number(value);

export class LocationFieldsDto {
  @IsOptional()
  @IsEnum(LocationType)
  locationType?: LocationType;

  @IsOptional()
  @Transform(toNullableNumber)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @IsNumber()
  @Min(-180)
  @Max(180)
  long?: number | null;
}
