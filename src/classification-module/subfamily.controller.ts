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
import { SubfamilyService } from './subfamily.service';
import * as createSubfamilyDto_1 from './dto/create-subfamily.dto';
import * as updateSubfamilyDto_1 from './dto/update-subfamily.dto';
import { ListSubfamilyDto } from './dto/list-subfamily.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Subfamily } from './entities/subfamily.entity';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';

@Controller('classification/subfamilies')
export class SubfamilyController {
  constructor(private readonly subfamilyService: SubfamilyService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_SUBFAMILY)
  create(
    @Body() createSubfamilyDto: createSubfamilyDto_1.CreateSubfamilyDto,
  ): Promise<SuccessResponse<Subfamily>> {
    return this.subfamilyService.create(createSubfamilyDto);
  }

  @Get()
  findAll(): Promise<SuccessResponse<Subfamily[]>> {
    return this.subfamilyService.findAll();
  }

  @Post('list')
  findFiltered(@Body() listSubfamilyDto: ListSubfamilyDto): Promise<
    SuccessResponse<{
      items: Subfamily[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.subfamilyService.findFiltered(listSubfamilyDto);
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.subfamilyService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="sous-familles-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_SUBFAMILY)
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<Subfamily>> {
    return this.subfamilyService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_SUBFAMILY)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateSubfamilyDto: updateSubfamilyDto_1.UpdateSubfamilyDto,
  ): Promise<SuccessResponse<Subfamily>> {
    return this.subfamilyService.update(id, updateSubfamilyDto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_SUBFAMILY)
  remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.subfamilyService.remove(id);
  }
}
