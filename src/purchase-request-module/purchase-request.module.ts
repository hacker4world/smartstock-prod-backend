import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PurchaseRequest } from './entities/purchase-request.entity';
import { PurchaseRequestItem } from './entities/purchase-request-item.entity';
import { Product } from 'src/product-module/entities/product.entity';
import { PurchaseRequestService } from './purchase-request.service';
import { PurchaseRequestController } from './purchase-request.controller';
import { DocumentModule } from 'src/common/document-generation/documents.module';
import { NotificationsModule } from 'src/notifications-module/notifications.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([PurchaseRequest, PurchaseRequestItem, Product]),
    NotificationsModule,
    DocumentModule,
  ],
  controllers: [PurchaseRequestController],
  providers: [PurchaseRequestService],
  exports: [],
})
export class PurchaseRequestModule {}
