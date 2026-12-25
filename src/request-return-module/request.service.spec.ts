import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { RequestService } from './request.service';
import { ProductRequest } from './entities/request.entity';
import { RequestItem } from './entities/request-items.entity';
import { Product } from '../product-module/entities/product.entity';
import { ConstructionSite } from '../construction-site-module/entities/construction-site.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { Export } from '../import-export-module/entities/export.entity';
import { ExportItem } from '../import-export-module/entities/export-item.entity';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';
import { PdfGenerationService } from '../common/document-generation/document-generation.service';
import { BadRequestException } from '@nestjs/common';
import { CreateMobileProductRequestDto } from './dto/create-mobile-product-request.dto';

describe('RequestService', () => {
  let service: RequestService;
  let productRepository: jest.Mocked<Repository<Product>>;
  let constructionSiteRepository: jest.Mocked<Repository<ConstructionSite>>;
  let accountRepository: jest.Mocked<Repository<Account>>;
  let requestRepository: jest.Mocked<Repository<ProductRequest>>;
  let notificationsService: { create: jest.Mock };

  beforeEach(async () => {
    notificationsService = { create: jest.fn().mockResolvedValue({}) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RequestService,
        {
          provide: getRepositoryToken(ProductRequest),
          useValue: {
            create: jest.fn((entity) => entity),
            save: jest.fn(async (entity) => ({ ...entity, id: 1 })),
            findOne: jest.fn(),
            findAndCount: jest.fn(),
            remove: jest.fn(),
          },
        },
        { provide: getRepositoryToken(RequestItem), useValue: { find: jest.fn() } },
        {
          provide: getRepositoryToken(Product),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(ConstructionSite),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(Account),
          useValue: { findOne: jest.fn() },
        },
        { provide: getRepositoryToken(Export), useValue: {} },
        { provide: getRepositoryToken(ExportItem), useValue: {} },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue(10) } },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: PdfGenerationService, useValue: { generateFicheExpeditionForDemande: jest.fn().mockResolvedValue({ filename: 'fiche.html' }) } },
      ],
    }).compile();

    service = module.get<RequestService>(RequestService);
    productRepository = module.get(getRepositoryToken(Product));
    constructionSiteRepository = module.get(
      getRepositoryToken(ConstructionSite),
    );
    accountRepository = module.get(getRepositoryToken(Account));
    requestRepository = module.get(getRepositoryToken(ProductRequest));
  });

  describe('createForAccount', () => {
    it('creates a request with the account resolved from the JWT', async () => {
      productRepository.findOne.mockResolvedValue({
        id: 2,
        name: 'Sable',
      } as Product);
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
      } as ConstructionSite);
      accountRepository.findOne.mockResolvedValue({ id: 7 } as Account);
      requestRepository.findOne.mockResolvedValue({
        id: 1,
        requestItems: [],
        constructionSite: { name: 'Stade' },
        account: { username: 'mobile-user' },
      } as unknown as ProductRequest);

      const dto = new CreateMobileProductRequestDto();
      dto.constructionSiteId = 1;
      dto.requestItems = [{ productId: 2, requestedStock: 5 }];

      const result = await service.createForAccount(7, dto);

      expect(requestRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          account: { id: 7 },
          constructionSite: { id: 1 },
          requestItems: [
            expect.objectContaining({
              product: { id: 2 },
              requestedStock: 5,
            }),
          ],
        }),
      );
      expect(result.data).toBeDefined();
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: NotificationType.NEW_REQUEST }),
        7,
      );
    });

    it('defaults the date to today when not provided', async () => {
      productRepository.findOne.mockResolvedValue({ id: 2 } as Product);
      constructionSiteRepository.findOne.mockResolvedValue({ id: 1 } as ConstructionSite);
      accountRepository.findOne.mockResolvedValue({ id: 7 } as Account);
      requestRepository.findOne.mockResolvedValue({ id: 1 } as ProductRequest);

      const dto = new CreateMobileProductRequestDto();
      dto.constructionSiteId = 1;
      dto.requestItems = [{ productId: 2, requestedStock: 1 }];

      await service.createForAccount(7, dto);

      const saved = requestRepository.save.mock.calls[0][0] as ProductRequest;
      expect(saved.date).toBe(new Date().toISOString().split('T')[0]);
    });

    it('rejects an empty request', async () => {
      const dto = new CreateMobileProductRequestDto();
      dto.constructionSiteId = 1;
      dto.requestItems = [];

      await expect(service.createForAccount(7, dto)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('confirm', () => {
    it('notifies other users when a request is confirmed', async () => {
      const pending = {
        id: 4,
        date: '2026-12-20',
        confirmed: false,
        requestItems: [{ product: { id: 2 } }],
      } as unknown as ProductRequest;
      requestRepository.findOne.mockResolvedValue(pending);
      productRepository.findOne.mockResolvedValue({ id: 2 } as Product);
      requestRepository.save.mockImplementation(async (entity: any) => entity);

      const result = await service.confirm(4, 7);

      expect(result.data.confirmed).toBe(true);
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: NotificationType.REQUEST_CONFIRMED }),
        7,
      );
    });
  });

  describe('findMyRequests', () => {
    it('scopes the list to the authenticated account', async () => {
      requestRepository.findAndCount.mockResolvedValue([
        [{ id: 3 } as ProductRequest],
        1,
      ]);

      const result = await service.findMyRequests(7, 1, 10);

      // The accountId filter must be applied so an account only ever sees
      // its own requests.
      expect(requestRepository.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            account: { id: 7 },
          }),
        }),
      );
      expect(result.data.items).toHaveLength(1);
      expect(result.data.lastPage).toBe(true);
    });

    it('serializes a request with its requestItems, matching what the mobile app reads', async () => {
      // The mobile history screen reads response.data.items[].requestItems.
      // This pins the wire format so a rename on either side fails here
      // instead of silently emptying the screen.
      const product = { id: 9, name: 'Sable' } as Product;
      requestRepository.findAndCount.mockResolvedValue([
        [
          {
            id: 3,
            requestItems: [
              { id: 31, product, requestedStock: 5 } as RequestItem,
            ],
          } as ProductRequest,
        ],
        1,
      ]);

      const result = await service.findMyRequests(7, 1, 10);

      expect(result.data.items).toHaveLength(1);
      expect(result.data.items[0].requestItems).toHaveLength(1);
      expect(result.data.items[0].requestItems[0].requestedStock).toBe(5);
    });

    it('reports more pages available when the page is not full', async () => {
      requestRepository.findAndCount.mockResolvedValue([
        [{ id: 3 } as ProductRequest],
        25,
      ]);

      const result = await service.findMyRequests(7, 1, 10);

      expect(result.data.lastPage).toBe(false);
    });
  });
});
