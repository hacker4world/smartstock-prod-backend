import { IsString, IsNotEmpty, IsInt, IsArray, ArrayNotEmpty } from 'class-validator';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class CreateConstructionSiteDto extends LocationFieldsDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  address: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsInt({ each: true })
  managerIds: number[];
}
