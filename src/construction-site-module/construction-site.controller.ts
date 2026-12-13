import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ConstructionSiteService } from './construction-site.service';
import { CreateConstructionSiteDto } from './dto/create-construction-site.dto';
import { UpdateConstructionSiteDto } from './dto/update-construction-site.dto';
import { ListConstructionSiteDto } from './dto/list-construction-site.dto';
import { SiteProductDto } from './dto/site-product.dto';
import { SiteStockDto } from './dto/site-stock.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { ConstructionSite } from './entities/construction-site.entity';
import { Export } from 'src/import-export-module/entities/export.entity';
import { Return } from 'src/request-return-module/entities/return.entity';
import { ProductRequest } from 'src/request-return-module/entities/request.entity';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';
import { Account } from 'src/accounts-module/entities/account.entity';
import type { Request } from 'express';

@Controller('construction-sites')
export class ConstructionSiteController {
  constructor(
    private readonly constructionSiteService: ConstructionSiteService,
  ) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_CONSTRUCTION_SITE)
  create(
    @Body() createConstructionSiteDto: CreateConstructionSiteDto,
  ): Promise<SuccessResponse<ConstructionSite>> {
    return this.constructionSiteService.create(createConstructionSiteDto);
  }

  @Get()
  findAll(): Promise<SuccessResponse<ConstructionSite[]>> {
    return this.constructionSiteService.findAll();
  }

  @Post('list')
  findFiltered(
    @Body() listConstructionSiteDto: ListConstructionSiteDto,
  ): Promise<
    SuccessResponse<{
      items: ConstructionSite[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.constructionSiteService.findFiltered(listConstructionSiteDto);
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.constructionSiteService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="chantiers-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  // ──────────────────────────────────────────────────────────────────────
  // MOBILE APP ENDPOINTS
  // Only protected by authentication (JwtAuthGuard), no role-based
  // permission is required for now.
  // ──────────────────────────────────────────────────────────────────────

  /**
   * Get all construction sites associated with the authenticated account.
   * GET /construction-sites/my-sites
   */
  @Get('my-sites')
  @UseGuards(JwtAuthGuard)
  getMySites(
    @Req() req: Request,
  ): Promise<SuccessResponse<ConstructionSite[]>> {
    const account = req['user'] as Account;
    const canManageAll =
      account.role?.permissions?.some(
        (p) => p.name === PermissionName.MANAGE_ALL_CONSTRUCTION_SITES,
      ) ?? false;
    return this.constructionSiteService.findSitesByAccount(
      account.id,
      canManageAll,
    );
  }

  /**
   * Get all products associated with a specific construction site.
   * A site is considered to have a product if there is a confirmed export
   * to that site containing the product in its items.
   * GET /construction-sites/:id/products
   */
  @Get(':id/products')
  @UseGuards(JwtAuthGuard)
  getSiteProducts(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<SiteProductDto[]>> {
    return this.constructionSiteService.findProductsBySite(id);
  }

  /**
   * Get the stock available for return on a construction site, per product.
   * For each delivered product: delivered, confirmed-returned, pending-return
   * and available quantities.
   * GET /construction-sites/:id/stock
   */
  @Get(':id/stock')
  @UseGuards(JwtAuthGuard)
  getSiteStock(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<SiteStockDto[]>> {
    return this.constructionSiteService.findSiteStock(id);
  }

  // ──────────────────────────────────────────────────────────────────────

  // NEW ENDPOINTS – placed before the :id route to avoid conflicts
  @Get(':id/exports')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_CONSTRUCTION_SITE)
  getExportsBySiteId(
    @Param('id', ParseIntPipe) id: number,
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: Export[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    return this.constructionSiteService.getExportsBySiteId(
      id,
      page ? +page : 1,
      pageSize ? +pageSize : undefined,
    );
  }

  @Get(':id/returns')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_CONSTRUCTION_SITE)
  getReturnsBySiteId(
    @Param('id', ParseIntPipe) id: number,
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: Return[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    return this.constructionSiteService.getReturnsBySiteId(
      id,
      page ? +page : 1,
      pageSize ? +pageSize : undefined,
    );
  }

  @Get(':id/requests')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_CONSTRUCTION_SITE)
  getRequestsBySiteId(
    @Param('id', ParseIntPipe) id: number,
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: ProductRequest[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    return this.constructionSiteService.getRequestsBySiteId(
      id,
      page ? +page : 1,
      pageSize ? +pageSize : undefined,
    );
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<ConstructionSite>> {
    return this.constructionSiteService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_CONSTRUCTION_SITE)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateConstructionSiteDto: UpdateConstructionSiteDto,
  ): Promise<SuccessResponse<ConstructionSite>> {
    return this.constructionSiteService.update(id, updateConstructionSiteDto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_CONSTRUCTION_SITE)
  remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.constructionSiteService.remove(id);
  }
}
