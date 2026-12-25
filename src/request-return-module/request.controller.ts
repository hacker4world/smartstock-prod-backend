// src/requests-module/product-request.controller.ts
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Req,
  ParseIntPipe,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { RequestService } from './request.service';
import { CreateProductRequestDto } from './dto/create-product-request.dto';
import { CreateMobileProductRequestDto } from './dto/create-mobile-product-request.dto';
import { ListProductRequestDto } from './dto/list-product-request.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { ProductRequest } from './entities/request.entity';
import { Export } from 'src/import-export-module/entities/export.entity';
import { TurnProductRequestIntoExportDto } from './dto/turn-product-request-into-export.dto';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';
import { assertPermission } from 'src/common/utils/permission-check';
import { Account } from 'src/accounts-module/entities/account.entity';
import type { Request } from 'express';

@Controller('product-request')
export class ProductRequestController {
  constructor(private readonly productRequestService: RequestService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.ACCESS_PENDING_REQUESTS_PAGE)
  async create(
    @Body() createDto: CreateProductRequestDto,
    @Req() req: Request,
  ): Promise<SuccessResponse<ProductRequest>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.productRequestService.create(createDto, actorAccountId);
  }

  /**
   * File a new product request from the mobile app.
   * The account is resolved from the authenticated user's JWT.
   * Only protected by authentication, no role-based permission required.
   * POST /product-request/mobile
   */
  @Post('mobile')
  @UseGuards(JwtAuthGuard)
  async createFromMobile(
    @Req() req: Request,
    @Body() createDto: CreateMobileProductRequestDto,
  ): Promise<SuccessResponse<ProductRequest>> {
    const account = req['user'] as Account;
    return this.productRequestService.createForAccount(
      account.id,
      createDto,
    );
  }

  @Post('list')
  @UseGuards(PermissionsGuard)
  @RequirePermission([
    PermissionName.ACCESS_PENDING_REQUESTS_PAGE,
    PermissionName.ACCESS_CONFIRMED_REQUESTS_PAGE,
  ])
  async list(
    @Req() req: Request,
    @Body() listDto: ListProductRequestDto,
  ): Promise<
    SuccessResponse<{
      items: ProductRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const account = req['user'] as Account;
    const confirmed = listDto.filters?.confirmed;

    if (confirmed === true) {
      assertPermission(account, PermissionName.ACCESS_CONFIRMED_REQUESTS_PAGE);
    } else if (confirmed === false) {
      assertPermission(account, PermissionName.ACCESS_PENDING_REQUESTS_PAGE);
    } else {
      // Without a status filter the result spans both lists, so both page
      // permissions are required.
      assertPermission(account, PermissionName.ACCESS_PENDING_REQUESTS_PAGE);
      assertPermission(account, PermissionName.ACCESS_CONFIRMED_REQUESTS_PAGE);
    }

    return this.productRequestService.findFiltered(listDto);
  }

  @Get('export/excel')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.EXPORT_CONFIRMED_REQUEST)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.productRequestService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="demandes-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  /**
   * List the requests filed by the authenticated account (mobile app).
   * The account is resolved from the JWT, so it is not part of the payload.
   * Only protected by authentication, no role-based permission required.
   * GET /product-request/my-requests?page=1&pageSize=20
   */
  @Get('my-requests')
  @UseGuards(JwtAuthGuard)
  async findMyRequests(
    @Req() req: Request,
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: ProductRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const account = req['user'] as Account;
    return this.productRequestService.findMyRequests(
      account.id,
      page ? +page : 1,
      pageSize ? +pageSize : undefined,
    );
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission([
    PermissionName.VIEW_PENDING_REQUEST,
    PermissionName.VIEW_CONFIRMED_REQUEST,
  ])
  async findOne(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<ProductRequest>> {
    const account = req['user'] as Account;
    const response = await this.productRequestService.findOne(id);
    assertPermission(
      account,
      response.data.confirmed
        ? PermissionName.VIEW_CONFIRMED_REQUEST
        : PermissionName.VIEW_PENDING_REQUEST,
    );
    return response;
  }

  @Patch(':id/confirm')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONFIRM_PENDING_REQUEST)
  async confirm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<SuccessResponse<ProductRequest>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.productRequestService.confirm(id, actorAccountId);
  }

  @Post(':id/turn-into-export')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONVERT_CONFIRMED_REQUEST)
  async turnIntoExport(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: TurnProductRequestIntoExportDto,
    @Req() req: Request,
  ): Promise<SuccessResponse<Export>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.productRequestService.turnIntoExport(
      id,
      dto,
      actorAccountId,
    );
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_PENDING_REQUEST)
  async remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.productRequestService.remove(id);
  }
}
