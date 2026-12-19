import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { TvaService } from './tva.service';
import { CreateTvaDto } from './dto/create-tva.dto';
import { UpdateTvaDto } from './dto/update-tva.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Tva } from './entities/tva.entity';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';

@Controller('tva')
export class TvaController {
  constructor(private readonly tvaService: TvaService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_TVA)
  create(@Body() createTvaDto: CreateTvaDto): Promise<SuccessResponse<Tva>> {
    return this.tvaService.create(createTvaDto);
  }

  @Get()
  findAll(): Promise<SuccessResponse<Tva[]>> {
    return this.tvaService.findAll();
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_TVA)
  findOne(@Param('id', ParseIntPipe) id: number): Promise<SuccessResponse<Tva>> {
    return this.tvaService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_TVA)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateTvaDto: UpdateTvaDto,
  ): Promise<SuccessResponse<Tva>> {
    return this.tvaService.update(id, updateTvaDto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_TVA)
  remove(@Param('id', ParseIntPipe) id: number): Promise<SuccessResponse<null>> {
    return this.tvaService.remove(id);
  }
}
