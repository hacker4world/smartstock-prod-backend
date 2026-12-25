import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { ExportService } from './export.service';
import { Export, ExportType } from './entities/export.entity';
import { ExportItem } from './entities/export-item.entity';
import { Product } from '../product-module/entities/product.entity';
import { Warehouse } from '../configuration-module/entities/warehouse.entity';
import { ConstructionSite } from '../construction-site-module/entities/construction-site.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';
import { PdfGenerationService } from '../common/document-generation/document-generation.service';

describe('ExportService per-warehouse stock', () => {
  let service: ExportService;
  let exportRepository: jest.Mocked<Repository<Export>>;
  let exportItemRepository: jest.Mocked<Repository<ExportItem>>;
  let productRepository: jest.Mocked<Repository<Product>>;
  let warehouseRepository: jest.Mocked<Repository<Warehouse>>;
  let constructionSiteRepository: jest.Mocked<Repository<ConstructionSite>>;
  let accountRepository: jest.Mocked<Repository<Account>>;
  let notificationsService: {
    create: jest.Mock;
    createStockAlert: jest.Mock;
  };
  let documentService: {
    generateFicheExpeditionForSortie: jest.Mock;
    generateBonDeLivraisonForSortie: jest.Mock;
  };

  beforeEach(async () => {
    exportRepository = {
      findOne: jest.fn(),
      find: jest.fn(),
      findAndCount: jest.fn(),
      create: jest.fn((entity) => entity),
      save: jest.fn(async (entity) => entity),
      remove: jest.fn(),
    } as unknown as jest.Mocked<Repository<Export>>;

    exportItemRepository = {
      create: jest.fn((entity) => entity),
      remove: jest.fn(),
    } as unknown as jest.Mocked<Repository<ExportItem>>;

    productRepository = {
      findOne: jest.fn(),
      save: jest.fn(async (entity) => entity),
    } as unknown as jest.Mocked<Repository<Product>>;

    warehouseRepository = {
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<Warehouse>>;

    constructionSiteRepository = {
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<ConstructionSite>>;

    accountRepository = {
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<Account>>;

    notificationsService = {
      create: jest.fn().mockResolvedValue({}),
      createStockAlert: jest.fn().mockResolvedValue({}),
    };

    documentService = {
      generateFicheExpeditionForSortie: jest
        .fn()
        .mockResolvedValue({ filename: 'fiche.html' }),
      generateBonDeLivraisonForSortie: jest
        .fn()
        .mockResolvedValue({ filename: 'bl.html' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExportService,
        { provide: getRepositoryToken(Export), useValue: exportRepository },
        {
          provide: getRepositoryToken(ExportItem),
          useValue: exportItemRepository,
        },
        { provide: getRepositoryToken(Product), useValue: productRepository },
        {
          provide: getRepositoryToken(Warehouse),
          useValue: warehouseRepository,
        },
        {
          provide: getRepositoryToken(ConstructionSite),
          useValue: constructionSiteRepository,
        },
        { provide: getRepositoryToken(Account), useValue: accountRepository },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: PdfGenerationService, useValue: documentService },
      ],
    }).compile();

    service = module.get<ExportService>(ExportService);
  });

  function makeProduct(overrides: Partial<Product> = {}): Product {
    return {
      id: 5,
      name: 'Sable',
      stock: 17,
      minimumStock: 5,
      warehouseStocks: [
        { warehouseId: 1, stock: 10, product: undefined } as any,
        { warehouseId: 2, stock: 7, product: undefined } as any,
      ],
      ...overrides,
    } as Product;
  }

  function makePendingSiteExport(): Export {
    return {
      id: 12,
      date: new Date('2026-12-20'),
      observation: '',
      confirmed: false,
      exportType: ExportType.TO_CONSTRUCTION_SITE,
      fromWarehouse: null,
      warehouse: null,
      constructionSite: { id: 3, name: 'Stade' },
      constructionSiteName: 'Stade',
      entrepriseName: '',
      address: '',
      matriculeFiscale: '',
      clientName: '',
      withTransporter: true,
      transporterName: 'Ali',
      transporterMatricule: '1234',
      account: { id: 7 },
      ficheExpedition: '',
      exportItems: [
        {
          id: 21,
          exitedStock: 8,
          unitPrice: 3,
          product: { id: 5, name: 'Sable', minimumStock: 5 },
          warehouseStocks: [
            {
              id: 31,
              warehouseId: 1,
              warehouse: { id: 1, name: 'Dépôt A' },
              exitedStock: 3,
            },
            {
              id: 32,
              warehouseId: 2,
              warehouse: { id: 2, name: 'Dépôt B' },
              exitedStock: 5,
            },
          ],
        } as ExportItem,
      ],
    } as Export;
  }

  it('deducts each warehouse according to the specified allocation on confirm', async () => {
    const exportEntity = makePendingSiteExport();
    const product = makeProduct({ minimumStock: 10 });
    exportRepository.findOne.mockResolvedValue(exportEntity);
    productRepository.findOne.mockResolvedValue(product);
    warehouseRepository.findOne.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      name: where.id === 1 ? 'Dépôt A' : 'Dépôt B',
    }));

    const response = await service.confirm(12, 42);

    expect(product.warehouseStocks[0].stock).toBe(7);
    expect(product.warehouseStocks[1].stock).toBe(2);
    expect(product.stock).toBe(9);
    expect(productRepository.save).toHaveBeenCalledWith(product);
    expect(documentService.generateFicheExpeditionForSortie).toHaveBeenCalled();
    expect(notificationsService.createStockAlert).toHaveBeenCalledWith(
      {
        productId: 5,
        productName: 'Sable',
        stock: 9,
        minimumStock: 10,
      },
      42,
    );
    expect(notificationsService.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: NotificationType.EXPORT_CONFIRMED }),
      42,
    );
    expect(response.data.confirmed).toBe(true);
  });

  it('rejects confirmation when a warehouse does not hold enough stock', async () => {
    const exportEntity = makePendingSiteExport();
    const product = makeProduct({
      stock: 8,
      warehouseStocks: [
        { warehouseId: 1, stock: 5 } as any,
        { warehouseId: 2, stock: 3 } as any,
      ],
    });
    exportRepository.findOne.mockResolvedValue(exportEntity);
    productRepository.findOne.mockResolvedValue(product);
    warehouseRepository.findOne.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      name: where.id === 1 ? 'Dépôt A' : 'Dépôt B',
    }));

    await expect(service.confirm(12)).rejects.toThrow(BadRequestException);
    expect(productRepository.save).not.toHaveBeenCalled();
    expect(exportRepository.save).not.toHaveBeenCalled();
  });

  it('rejects site/external exports without per-warehouse allocations', async () => {
    const exportEntity = makePendingSiteExport();
    exportEntity.exportItems[0].warehouseStocks = [];
    exportRepository.findOne.mockResolvedValue(exportEntity);
    productRepository.findOne.mockResolvedValue(makeProduct());

    await expect(service.confirm(12)).rejects.toThrow(
      'Veuillez préciser la quantité sortie par dépôt',
    );
    expect(productRepository.save).not.toHaveBeenCalled();
  });

  it('rejects allocations whose sum differs from the item quantity', async () => {
    const exportEntity = makePendingSiteExport();
    exportEntity.exportItems[0].warehouseStocks[1].exitedStock = 2;
    exportRepository.findOne.mockResolvedValue(exportEntity);
    productRepository.findOne.mockResolvedValue(makeProduct());
    warehouseRepository.findOne.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      name: where.id === 1 ? 'Dépôt A' : 'Dépôt B',
    }));

    await expect(service.confirm(12)).rejects.toThrow(
      'doit être égale à la quantité sortie',
    );
    expect(productRepository.save).not.toHaveBeenCalled();
  });

  it('persists per-warehouse allocations when creating a site export', async () => {
    productRepository.findOne.mockResolvedValue(makeProduct());
    warehouseRepository.findOne.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      name: where.id === 1 ? 'Dépôt A' : 'Dépôt B',
    }));
    constructionSiteRepository.findOne.mockResolvedValue({
      id: 3,
      name: 'Stade',
    } as ConstructionSite);
    accountRepository.findOne.mockResolvedValue({ id: 7 } as Account);
    const saved = { id: 12 } as Export;
    exportRepository.save.mockResolvedValue(saved);
    exportRepository.findOne.mockResolvedValue(saved);

    await service.create(
      {
        date: '2026-12-20',
        exportType: ExportType.TO_CONSTRUCTION_SITE,
        shippingMethod: 'Transporteur externe',
        constructionSiteId: 3,
        transporterName: 'Ali',
        transporterMatricule: '1234',
        accountId: 7,
        exportItems: [
          {
            productId: 5,
            exitedStock: 8,
            unitPrice: 3,
            warehouseStocks: [
              { warehouseId: 1, exitedStock: 3 },
              { warehouseId: 2, exitedStock: 5 },
            ],
          },
        ],
      },
      77,
    );

    expect(notificationsService.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: NotificationType.NEW_EXPORT }),
      77,
    );
    expect(exportRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        shippingMethod: 'Transporteur externe',
        exportItems: [
          expect.objectContaining({
            exitedStock: 8,
            warehouseStocks: [
              { warehouse: { id: 1 }, exitedStock: 3 },
              { warehouse: { id: 2 }, exitedStock: 5 },
            ],
          }),
        ],
      }),
    );
  });

  it('rejects create when an allocation targets a warehouse not linked to the product', async () => {
    productRepository.findOne.mockResolvedValue(makeProduct());
    accountRepository.findOne.mockResolvedValue({ id: 7 } as Account);
    constructionSiteRepository.findOne.mockResolvedValue({
      id: 3,
      name: 'Stade',
    } as ConstructionSite);
    warehouseRepository.findOne.mockResolvedValue({
      id: 99,
      name: 'Dépôt inconnu',
    } as Warehouse);

    await expect(
      service.create({
        date: '2026-12-20',
        exportType: ExportType.TO_CONSTRUCTION_SITE,
        shippingMethod: 'Nos propres moyens',
        constructionSiteId: 3,
        transporterName: 'Ali',
        transporterMatricule: '1234',
        accountId: 7,
        exportItems: [
          {
            productId: 5,
            exitedStock: 2,
            unitPrice: 3,
            warehouseStocks: [{ warehouseId: 99, exitedStock: 2 }],
          },
        ],
      }),
    ).rejects.toThrow('n\'est pas associé au dépôt');
  });
});
