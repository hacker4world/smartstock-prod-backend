// src/import-export-module/import-export.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MulterModule } from '@nestjs/platform-express';
import { Import } from './entities/import.entity';
import { ImportItem } from './entities/import-item.entity';
import { ImportItemWarehouse } from './entities/import-item-warehouse.entity';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { ProductModule } from 'src/product-module/product.module';
import { Product } from 'src/product-module/entities/product.entity';
import { ProductWarehouse } from 'src/product-module/entities/product-warehouse.entity';
import { Export } from './entities/export.entity';
import { ExportItem } from './entities/export-item.entity';
import { ExportItemWarehouse } from './entities/export-item-warehouse.entity';
import { ExportController } from './export.controller';
import { ExportService } from './export.service';
import { Warehouse } from 'src/configuration-module/entities/warehouse.entity';
import { ConstructionSite } from 'src/construction-site-module/entities/construction-site.entity';
import { Account } from 'src/accounts-module/entities/account.entity';
import { NotificationsModule } from 'src/notifications-module/notifications.module';
import { DocumentModule } from 'src/common/document-generation/documents.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Import,
      ImportItem,
      ImportItemWarehouse,
      Product,
      ProductWarehouse,
      Export,
      ExportItem,
      ExportItemWarehouse,
      Warehouse,
      ConstructionSite,
      Account,
    ]),
    ProductModule,
    NotificationsModule,
    DocumentModule,
  ],
  controllers: [ImportController, ExportController],
  providers: [ImportService, ExportService],
  exports: [ImportService],
})
export class ImportExportModule {}
