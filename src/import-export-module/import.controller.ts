// src/import-export-module/import.controller.ts
import {
  BadRequestException,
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
  UseInterceptors,
  UploadedFiles,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ImportService } from './import.service';
import { CreateImportDto } from './dto/create-import.dto';
import { UpdateImportDto } from './dto/update-import.dto';
import { ListImportDto } from './dto/list-import.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Import } from './entities/import.entity';
import { multerOptions } from '../common/multer/multer.config';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';
import { Account } from 'src/accounts-module/entities/account.entity';

@Controller('imports')
export class ImportController {
  constructor(private readonly importService: ImportService) {}

  @Post()
  @UseInterceptors(FilesInterceptor('files', 2, multerOptions))
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_IMPORT)
  create(
    @Body() createImportDto: CreateImportDto,
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: Request,
  ): Promise<SuccessResponse<Import>> {
    const bonDeCommande = files?.[0]?.filename;
    const bonDeLivraison = files?.[1]?.filename;

    if (!bonDeCommande || !bonDeLivraison) {
      throw new BadRequestException(
        'Le bon de commande et le bon de livraison sont obligatoires.',
      );
    }

    const actorAccountId = (req['user'] as Account | undefined)?.id;

    return this.importService.create(
      createImportDto,
      bonDeCommande,
      bonDeLivraison,
      actorAccountId,
    );
  }

  @Get()
  findAll(): Promise<SuccessResponse<Import[]>> {
    return this.importService.findAll();
  }

  @Get('export/excel')
  @UseGuards(JwtAuthGuard)
  async exportToExcel(
    @Query('confirmed') confirmed?: string,
  ): Promise<StreamableFile> {
    const confirmedFilter =
      confirmed === 'true' ? true : confirmed === 'false' ? false : undefined;
    const buffer = await this.importService.exportToExcel(confirmedFilter);
    const date = new Date().toISOString().slice(0, 10);
    const suffix =
      confirmedFilter === true
        ? 'confirmees'
        : confirmedFilter === false
          ? 'en-attente'
          : 'toutes';

    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="entrees-${suffix}-${date}.xlsx"`,
      length: buffer.length,
    });
  }

  @Get('stats')
  @UseGuards(JwtAuthGuard)
  findStats(@Query('confirmed') confirmed?: string): Promise<
    SuccessResponse<{
      totalImports: number;
      totalProducts: number;
      totalQuantity: number;
      totalValue: number;
    }>
  > {
    const confirmedFilter =
      confirmed === 'true' ? true : confirmed === 'false' ? false : undefined;
    return this.importService.findStats(confirmedFilter);
  }

  @Post('list')
  findFiltered(@Body() listImportDto: ListImportDto): Promise<
    SuccessResponse<{
      items: Import[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.importService.findFiltered(listImportDto);
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_IMPORT)
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<Import>> {
    return this.importService.findOne(id);
  }

  @Patch(':id')
  @UseInterceptors(FilesInterceptor('files', 2, multerOptions))
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateImportDto: UpdateImportDto,
    @UploadedFiles() files: Express.Multer.File[],
  ): Promise<SuccessResponse<Import>> {
    const bonDeCommande = files?.[0]?.filename;
    const bonDeLivraison = files?.[1]?.filename;
    return this.importService.update(
      id,
      updateImportDto,
      bonDeCommande,
      bonDeLivraison,
    );
  }

  @Patch(':id/confirm')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONFIRM_IMPORT)
  confirm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<SuccessResponse<Import>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.importService.confirm(id, actorAccountId);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DENY_IMPORT)
  remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<null>> {
    return this.importService.remove(id);
  }
}
