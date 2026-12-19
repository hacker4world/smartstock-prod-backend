import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class UpdateManufacturerDto extends LocationFieldsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  contact?: string;

  @IsOptional()
  @IsString()
  address?: string;
}
