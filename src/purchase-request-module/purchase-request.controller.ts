import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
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

@Controller('purchase-requests')
export class PurchaseRequestController {
  constructor(
    private readonly purchaseRequestService: PurchaseRequestService,
  ) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_PURCHASE_REQUEST)
  create(
    @Body() createDto: CreatePurchaseRequestDto,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    return this.purchaseRequestService.create(createDto);
  }

  @Post('list')
  @UseGuards(JwtAuthGuard)
  list(@Body() listDto: ListPurchaseRequestDto): Promise<
    SuccessResponse<{
      items: PurchaseRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.purchaseRequestService.findFiltered(listDto);
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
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
  @RequirePermission(PermissionName.VIEW_PURCHASE_REQUEST)
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    return this.purchaseRequestService.findOne(id);
  }

  @Patch(':id/confirm')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONFIRM_PURCHASE_REQUEST)
  confirm(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    return this.purchaseRequestService.confirm(id);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DENY_PURCHASE_REQUEST)
  deny(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.purchaseRequestService.deny(id);
  }
}
