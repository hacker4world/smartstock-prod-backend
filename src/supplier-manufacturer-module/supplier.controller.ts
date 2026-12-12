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
import { SupplierService } from './supplier.service';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { ListSupplierDto } from './dto/list-supplier.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Supplier } from './entities/supplier.entity';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { PermissionName } from 'src/roles-module/permission.enum';

@Controller('suppliers')
export class SupplierController {
  constructor(private readonly supplierService: SupplierService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_SUPPLIER)
  create(
    @Body() createSupplierDto: CreateSupplierDto,
  ): Promise<SuccessResponse<Supplier>> {
    return this.supplierService.create(createSupplierDto);
  }

  @Get()
  findAll(): Promise<SuccessResponse<Supplier[]>> {
    return this.supplierService.findAll();
  }

  @Get('options')
  @UseGuards(JwtAuthGuard)
  findAllOptions(): Promise<SuccessResponse<{ id: number; name: string }[]>> {
    return this.supplierService.findAllOptions();
  }

  @Post('list')
  findFiltered(@Body() listSupplierDto: ListSupplierDto): Promise<
    SuccessResponse<{
      items: Supplier[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.supplierService.findFiltered(listSupplierDto);
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.supplierService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="fournisseurs-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<Supplier>> {
    return this.supplierService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_SUPPLIER)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateSupplierDto: UpdateSupplierDto,
  ): Promise<SuccessResponse<Supplier>> {
    return this.supplierService.update(id, updateSupplierDto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_SUPPLIER)
  remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.supplierService.remove(id);
  }

  @Get(':id/stats')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_SUPPLIER)
  getStats(@Param('id', ParseIntPipe) id: number): Promise<
    SuccessResponse<{
      productCount: number;
      importCount: number;
    }>
  > {
    return this.supplierService.getStats(id);
  }
}
