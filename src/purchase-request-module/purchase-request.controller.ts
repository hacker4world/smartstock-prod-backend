import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { PurchaseRequestService } from './purchase-request.service';
import { CreatePurchaseRequestDto } from './dto/create-purchase-request.dto';
import { ListPurchaseRequestDto } from './dto/list-purchase-request.dto';
import { PurchaseRequest } from './entities/purchase-request.entity';
import { SuccessResponse } from '../common/utils/success-response';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';
import { Account } from 'src/accounts-module/entities/account.entity';
import { assertPermission } from 'src/common/utils/permission-check';
import type { Request } from 'express';

@Controller('purchase-requests')
export class PurchaseRequestController {
  constructor(
    private readonly purchaseRequestService: PurchaseRequestService,
  ) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_PENDING_PURCHASE_REQUEST)
  create(
    @Body() createDto: CreatePurchaseRequestDto,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    return this.purchaseRequestService.create(createDto);
  }

  @Post('list')
  @UseGuards(PermissionsGuard)
  @RequirePermission([
    PermissionName.ACCESS_PENDING_PURCHASE_REQUESTS_PAGE,
    PermissionName.ACCESS_CONFIRMED_PURCHASE_REQUESTS_PAGE,
  ])
  list(
    @Req() req: Request,
    @Body() listDto: ListPurchaseRequestDto,
  ): Promise<
    SuccessResponse<{
      items: PurchaseRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const account = req['user'] as Account;
    const confirmed = listDto.filters?.confirmed;

    if (confirmed === true) {
      assertPermission(
        account,
        PermissionName.ACCESS_CONFIRMED_PURCHASE_REQUESTS_PAGE,
      );
    } else if (confirmed === false) {
      assertPermission(
        account,
        PermissionName.ACCESS_PENDING_PURCHASE_REQUESTS_PAGE,
      );
    } else {
      assertPermission(account, PermissionName.ACCESS_PENDING_PURCHASE_REQUESTS_PAGE);
      assertPermission(account, PermissionName.ACCESS_CONFIRMED_PURCHASE_REQUESTS_PAGE);
    }

    return this.purchaseRequestService.findFiltered(listDto);
  }

  @Get('export/excel')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.EXPORT_CONFIRMED_PURCHASE_REQUEST)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.purchaseRequestService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="demandes-achat-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission([
    PermissionName.VIEW_PENDING_PURCHASE_REQUEST,
    PermissionName.VIEW_CONFIRMED_PURCHASE_REQUEST,
  ])
  async findOne(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    const account = req['user'] as Account;
    const response = await this.purchaseRequestService.findOne(id);
    assertPermission(
      account,
      response.data.confirmed
        ? PermissionName.VIEW_CONFIRMED_PURCHASE_REQUEST
        : PermissionName.VIEW_PENDING_PURCHASE_REQUEST,
    );
    return response;
  }

  @Patch(':id/confirm')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONFIRM_PENDING_PURCHASE_REQUEST)
  confirm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.purchaseRequestService.confirm(id, actorAccountId);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_PENDING_PURCHASE_REQUEST)
  deny(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.purchaseRequestService.deny(id);
  }
}
