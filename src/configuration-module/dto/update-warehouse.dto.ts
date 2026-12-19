import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class UpdateWarehouseDto extends LocationFieldsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  address?: string;
}
