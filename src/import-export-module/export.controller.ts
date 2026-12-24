import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ExportService } from './export.service';
import { CreateExportDto } from './dto/create-export.dto';
import { UpdateExportDto } from './dto/update-export.dto';
import { ListExportDto } from './dto/list-export.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Export } from './entities/export.entity';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';
import { Account } from 'src/accounts-module/entities/account.entity';

@Controller('exports')
export class ExportController {
  constructor(private readonly exportService: ExportService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_EXPORT)
  create(
    @Body() createExportDto: CreateExportDto,
    @Req() req: Request,
  ): Promise<SuccessResponse<Export>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.exportService.create(createExportDto, actorAccountId);
  }

  @Get()
  findAll(): Promise<SuccessResponse<Export[]>> {
    return this.exportService.findAll();
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
  async exportToExcel(): Promise<StreamableFile> {
    const buffer = await this.exportService.exportToExcel();
    const date = new Date().toISOString().slice(0, 10);

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="sorties-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  @Post('list')
  findFiltered(@Body() listExportDto: ListExportDto): Promise<
    SuccessResponse<{
      items: Export[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.exportService.findFiltered(listExportDto);
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_EXPORT)
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<Export>> {
    return this.exportService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateExportDto: UpdateExportDto,
  ): Promise<SuccessResponse<Export>> {
    return this.exportService.update(id, updateExportDto);
  }

  @Patch(':id/confirm')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONFIRM_EXPORT)
  confirm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<SuccessResponse<Export>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.exportService.confirm(id, actorAccountId);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DENY_EXPORT)
  remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.exportService.remove(id);
  }

  @Get('/document/:id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_EXPORT)
  generateDocument(@Param('id', ParseIntPipe) id: number) {
    return this.exportService.generateDocument(id);
  }
}