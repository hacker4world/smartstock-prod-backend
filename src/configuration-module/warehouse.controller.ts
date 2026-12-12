import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { WarehouseService } from './warehouse.service';
import * as createWarehouseDto_1 from './dto/create-warehouse.dto';
import * as updateWarehouseDto_1 from './dto/update-warehouse.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Warehouse } from './entities/warehouse.entity';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { PermissionName } from 'src/roles-module/permission.enum';

@Controller('configuration/warehouses')
export class WarehouseController {
  constructor(private readonly warehouseService: WarehouseService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_WAREHOUSE)
  create(
    @Body() createWarehouseDto: createWarehouseDto_1.CreateWarehouseDto,
  ): Promise<SuccessResponse<Warehouse>> {
    return this.warehouseService.create(createWarehouseDto);
  }

  @Get()
  findAll(): Promise<SuccessResponse<Warehouse[]>> {
    return this.warehouseService.findAll();
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.warehouseService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="depots-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_WAREHOUSE)
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<Warehouse>> {
    return this.warehouseService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_WAREHOUSE)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateWarehouseDto: updateWarehouseDto_1.UpdateWarehouseDto,
  ): Promise<SuccessResponse<Warehouse>> {
    return this.warehouseService.update(id, updateWarehouseDto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_WAREHOUSE)
  remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.warehouseService.remove(id);
  }
}
