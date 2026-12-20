import {
  IsDateString,
  IsOptional,
  IsString,
  IsBoolean,
  IsArray,
  ArrayMinSize,
  ValidateNested,
  IsNumber,
  Min,
} from 'class-validator';
import { Type, Transform, plainToInstance } from 'class-transformer';
import { ImportItemWarehouseStockDto } from './create-import.dto';

export class UpdateImportItemDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  id?: number;

  @Type(() => Number)
  @IsNumber()
  productId: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitPrice: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ImportItemWarehouseStockDto)
  warehouseStocks: ImportItemWarehouseStockDto[];
}

export class UpdateImportDto {
  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  observation?: string;

  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  supplierId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  manufacturerId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  accountId?: number;

  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const parsed = JSON.parse(value);
    return plainToInstance(UpdateImportItemDto, parsed);
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  importItems?: UpdateImportItemDto[];
}
