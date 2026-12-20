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
import { ProductService } from './product.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ListProductDto } from './dto/list-product.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Product } from './entities/product.entity';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { PermissionName } from 'src/roles-module/permission.enum';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';

@Controller('products')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_PRODUCT)
  create(
    @Body() createProductDto: CreateProductDto,
  ): Promise<SuccessResponse<Product>> {
    return this.productService.create(createProductDto);
  }

  @Get()
  findAll(): Promise<SuccessResponse<Product[]>> {
    return this.productService.findAll();
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.productService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="produits-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  @Get('options')
  @UseGuards(JwtAuthGuard)
  findAllOptions(): Promise<
    SuccessResponse<
      {
        id: number;
        name: string;
        warehouseStocks: {
          warehouseId: number;
          stock: number;
          warehouse: { id: number; name: string } | null;
        }[];
      }[]
    >
  > {
    return this.productService.findAllOptions();
  }

  @Get('stats')
  findStats(): Promise<
    SuccessResponse<{
      totalProducts: number;
      limitedStockProducts: number;
      outOfStockProducts: number;
    }>
  > {
    return this.productService.findStats();
  }

  @Post('list')
  findFiltered(@Body() listProductDto: ListProductDto): Promise<
    SuccessResponse<{
      items: Product[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    return this.productService.findFiltered(listProductDto);
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_PRODUCT)
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<Product>> {
    return this.productService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_PRODUCT)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateProductDto: UpdateProductDto,
  ): Promise<SuccessResponse<Product>> {
    return this.productService.update(id, updateProductDto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_PRODUCT)
  remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.productService.remove(id);
  }
}
