import {
  IsString,
  IsNotEmpty,
  IsInt,
  IsOptional,
  IsEnum,
  IsArray,
  ArrayNotEmpty,
} from 'class-validator';
import { ConstructionSiteStatus } from '../entities/construction-site.entity';
import { LocationFieldsDto } from '../../common/dto/location-fields.dto';

export class UpdateConstructionSiteDto extends LocationFieldsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  address?: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsInt({ each: true })
  managerIds?: number[];

  @IsOptional()
  @IsEnum(ConstructionSiteStatus)
  status?: ConstructionSiteStatus;
}
