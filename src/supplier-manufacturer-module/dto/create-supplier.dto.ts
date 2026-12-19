import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class CreateSupplierDto extends LocationFieldsDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  contact: string;

  @IsOptional()
  @IsString()
  address?: string;
}
