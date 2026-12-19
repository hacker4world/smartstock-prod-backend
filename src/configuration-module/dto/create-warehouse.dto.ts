import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class CreateWarehouseDto extends LocationFieldsDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  address?: string;
}
