import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class UpdateSupplierDto extends LocationFieldsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  contact?: string;

  @IsOptional()
  @IsString()
  address?: string;
}
