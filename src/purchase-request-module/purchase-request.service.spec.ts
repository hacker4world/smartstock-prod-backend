import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { PurchaseRequestService } from './purchase-request.service';
import { PurchaseRequest } from './entities/purchase-request.entity';
import { PurchaseRequestItem } from './entities/purchase-request-item.entity';
import { Product } from '../product-module/entities/product.entity';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';
import { PdfGenerationService } from '../common/document-generation/document-generation.service';

describe('PurchaseRequestService', () => {
  let service: PurchaseRequestService;
  let purchaseRequestRepository: {
    findOne: jest.Mock;
    save: jest.Mock;
  };
  let productRepository: { findOne: jest.Mock };
  let notificationsService: { create: jest.Mock };

  beforeEach(async () => {
    purchaseRequestRepository = {
      findOne: jest.fn(),
      save: jest.fn(async (entity) => entity),
    };
    productRepository = { findOne: jest.fn() };
    notificationsService = { create: jest.fn().mockResolvedValue({}) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PurchaseRequestService,
        {
          provide: getRepositoryToken(PurchaseRequest),
          useValue: purchaseRequestRepository,
        },
        {
          provide: getRepositoryToken(PurchaseRequestItem),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Product),
          useValue: productRepository,
        },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: NotificationsService, useValue: notificationsService },
        {
          provide: PdfGenerationService,
          useValue: {
            generateDemandeAchatForPurchaseRequest: jest
              .fn()
              .mockResolvedValue({ filename: 'demande.html' }),
          },
        },
      ],
    }).compile();

    service = module.get<PurchaseRequestService>(PurchaseRequestService);
  });

  it('notifies other users when a purchase request is confirmed', async () => {
    const pending = {
      id: 6,
      date: '2026-12-20',
      confirmed: false,
      purchaseRequestItems: [{ product: { id: 2 } }],
    } as unknown as PurchaseRequest;
    purchaseRequestRepository.findOne.mockResolvedValue(pending);
    productRepository.findOne.mockResolvedValue({ id: 2 } as Product);

    const result = await service.confirm(6, 11);

    expect(result.data.confirmed).toBe(true);
    expect(notificationsService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.PURCHASE_REQUEST_CONFIRMED,
      }),
      11,
    );
  });
});
