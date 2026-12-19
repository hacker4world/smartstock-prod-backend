import { IsString, IsNotEmpty, IsInt } from 'class-validator';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class CreateConstructionSiteDto extends LocationFieldsDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  address: string;

  @IsInt()
  @IsNotEmpty()
  managerId: number;
}
