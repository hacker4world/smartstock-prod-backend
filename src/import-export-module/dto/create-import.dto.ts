import {
  IsDateString,
  IsOptional,
  IsString,
  IsArray,
  ArrayMinSize,
  ValidateNested,
  IsNumber,
  IsInt,
  Min,
  IsNotEmpty,
} from 'class-validator';
import { Type, Transform, plainToInstance } from 'class-transformer';

export class ImportItemWarehouseStockDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  warehouseId: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  enteredStock: number;
}

export class CreateImportItemDto {
  @Type(() => Number)
  @IsNumber()
  @IsNotEmpty()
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

export class CreateImportDto {
  @IsDateString()
  date: string;

  @IsOptional()
  @IsString()
  observation?: string;

  @Type(() => Number)
  @IsNumber()
  @IsNotEmpty()
  supplierId: number;

  @Type(() => Number)
  @IsNumber()
  @IsNotEmpty()
  manufacturerId: number;

  @Type(() => Number)
  @IsNumber()
  @IsNotEmpty()
  accountId: number;

  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const parsed = JSON.parse(value);
    return plainToInstance(CreateImportItemDto, parsed);
  })
  @IsArray()
  @ValidateNested({ each: true })
  @IsOptional()
  importItems?: CreateImportItemDto[];
}
