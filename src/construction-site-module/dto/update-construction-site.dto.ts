import {
  IsString,
  IsNotEmpty,
  IsInt,
  IsOptional,
  IsEnum,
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
  @IsInt()
  @IsNotEmpty()
  managerId?: number;

  @IsOptional()
  @IsEnum(ConstructionSiteStatus)
  status?: ConstructionSiteStatus;
}
