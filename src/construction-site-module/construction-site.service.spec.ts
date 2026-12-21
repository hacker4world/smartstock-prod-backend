import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { ConstructionSiteService } from './construction-site.service';
import { ConstructionSite } from './entities/construction-site.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { Export } from '../import-export-module/entities/export.entity';
import { Return } from '../request-return-module/entities/return.entity';
import { ReturnItem } from '../request-return-module/entities/return-item.entity';
import { ProductRequest } from '../request-return-module/entities/request.entity';
import { Product } from '../product-module/entities/product.entity';
import { ExportItem } from '../import-export-module/entities/export-item.entity';
import { NotFoundException } from '@nestjs/common';

describe('ConstructionSiteService', () => {
  let service: ConstructionSiteService;
  let constructionSiteRepository: jest.Mocked<Repository<ConstructionSite>>;
  let accountRepository: jest.Mocked<Repository<Account>>;
  let exportRepository: jest.Mocked<Repository<Export>>;

  const mockConfigService = {
    get: jest.fn().mockReturnValue(10),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConstructionSiteService,
        {
          provide: getRepositoryToken(ConstructionSite),
          useValue: {
            find: jest.fn(),
            findOne: jest.fn(),
            findAndCount: jest.fn(),
            createQueryBuilder: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            remove: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Account),
          useValue: { findOne: jest.fn(), find: jest.fn() },
        },
        { provide: getRepositoryToken(Export), useValue: { find: jest.fn(), findAndCount: jest.fn() } },
        { provide: getRepositoryToken(Return), useValue: { find: jest.fn(), findAndCount: jest.fn() } },
        { provide: getRepositoryToken(ProductRequest), useValue: { findAndCount: jest.fn() } },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<ConstructionSiteService>(ConstructionSiteService);
    constructionSiteRepository = module.get(
      getRepositoryToken(ConstructionSite),
    );
    accountRepository = module.get(getRepositoryToken(Account));
    exportRepository = module.get(getRepositoryToken(Export));
  });

  describe('findSitesByAccount', () => {
    function mockManagedSitesQuery(sites: ConstructionSite[]) {
      const qb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue(sites),
      };
      (
        constructionSiteRepository.createQueryBuilder as jest.Mock
      ).mockReturnValue(qb);
      return qb;
    }

    it('returns only the sites managed by the account, with all their managers', async () => {
      const managedSite: Partial<ConstructionSite> = {
        id: 1,
        name: 'Stade Rades',
        address: 'stade rades',
        managers: [
          { id: 1, firstname: 'Alice', lastname: 'Martin' } as Account,
          { id: 2, firstname: 'Bob', lastname: 'Durand' } as Account,
        ],
      };

      const qb = mockManagedSitesQuery([
        managedSite as ConstructionSite,
      ]);

      const result = await service.findSitesByAccount(1);

      expect(result.data).toHaveLength(1);
      expect(result.data.map((s) => s.id)).toEqual([1]);
      expect(result.data[0].managers.map((m) => m.id)).toEqual([1, 2]);
      expect(constructionSiteRepository.createQueryBuilder).toHaveBeenCalledWith(
        'site',
      );
      expect(qb.leftJoinAndSelect).toHaveBeenCalledWith(
        'site.managers',
        'manager',
      );
      expect(qb.where).toHaveBeenCalledWith(
        expect.stringContaining(
          'EXISTS (SELECT 1 FROM construction_site_managers csm',
        ),
        { accountId: 1 },
      );
      expect(qb.orderBy).toHaveBeenCalledWith('site.createdAt', 'DESC');
      expect(exportRepository.find).not.toHaveBeenCalled();
    });

    it('does not include sites the account only exported to', async () => {
      mockManagedSitesQuery([]);

      const result = await service.findSitesByAccount(9);

      expect(result.data).toEqual([]);
      expect(exportRepository.find).not.toHaveBeenCalled();
    });

    it('returns an empty list when the account has no sites', async () => {
      mockManagedSitesQuery([]);

      const result = await service.findSitesByAccount(99);

      expect(result.data).toEqual([]);
    });

    it('returns all construction sites when manageAll is true', async () => {
      const allSites = [
        { id: 1, name: 'Stade Rades', address: 'stade rades' },
        { id: 2, name: 'Pont de Bizerte', address: 'bizerte' },
        { id: 3, name: 'Metro Sfax', address: 'sfax' },
      ] as ConstructionSite[];

      constructionSiteRepository.find.mockResolvedValue(allSites);

      const result = await service.findSitesByAccount(99, true);

      expect(result.data).toHaveLength(3);
      expect(result.data.map((s) => s.id)).toEqual([1, 2, 3]);
      expect(constructionSiteRepository.find).toHaveBeenCalledWith({
        relations: ['managers'],
        order: { createdAt: 'DESC' },
      });
      expect(exportRepository.find).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    const managerOne = {
      id: 1,
      firstname: 'Alice',
      lastname: 'Martin',
    } as Account;
    const managerTwo = {
      id: 2,
      firstname: 'Bob',
      lastname: 'Durand',
    } as Account;

    it('creates a site with multiple managers', async () => {
      accountRepository.find.mockResolvedValue([managerOne, managerTwo]);
      const createdSite = {
        id: 10,
        name: 'Pont',
        address: 'Tunis',
        managers: [managerOne, managerTwo],
      } as ConstructionSite;
      constructionSiteRepository.create.mockReturnValue(createdSite);
      constructionSiteRepository.save.mockResolvedValue(createdSite);

      const result = await service.create({
        name: 'Pont',
        address: 'Tunis',
        locationType: 'manual' as any,
        managerIds: [2, 1, 2],
      });

      expect(accountRepository.find).toHaveBeenCalledWith({
        where: { id: expect.anything() },
      });
      expect(constructionSiteRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Pont',
          address: 'Tunis',
          managers: [managerOne, managerTwo],
        }),
      );
      expect(result.data.managers.map((m) => m.id)).toEqual([1, 2]);
    });

    it('throws when one of the managers does not exist', async () => {
      accountRepository.find.mockResolvedValue([managerOne]);

      await expect(
        service.create({
          name: 'Pont',
          address: 'Tunis',
          locationType: 'manual' as any,
          managerIds: [1, 99],
        }),
      ).rejects.toThrow(NotFoundException);
      expect(constructionSiteRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('findProductsBySite', () => {
    it('throws when the site does not exist', async () => {
      constructionSiteRepository.findOne.mockResolvedValue(null);

      await expect(service.findProductsBySite(9999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('aggregates quantities of products across confirmed exports', async () => {
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
        name: 'Stade',
      } as ConstructionSite);

      const product: Partial<Product> = {
        id: 2,
        name: 'Sable de construction',
        stock: 149,
        minimumStock: 15,
        averagePrice: 181.29,
        unit: undefined,
        category: undefined,
      };

      exportRepository.find.mockResolvedValue([
        {
          exportItems: [
            { product, exitedStock: 20 } as ExportItem,
            { product, exitedStock: 30 } as ExportItem,
          ],
        } as Export,
      ]);

      const result = await service.findProductsBySite(1);

      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe(2);
      expect(result.data[0].quantiteLivre).toBe(50);
      expect(result.data[0].name).toBe('Sable de construction');
    });

    it('returns an empty list when the site has no confirmed export', async () => {
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
      } as ConstructionSite);
      exportRepository.find.mockResolvedValue([]);

      const result = await service.findProductsBySite(1);

      expect(result.data).toEqual([]);
    });
  });

  describe('findSiteStock', () => {
    const product: Partial<Product> = {
      id: 2,
      name: 'Sable de construction',
      stock: 149,
      minimumStock: 15,
      averagePrice: 181.29,
      unit: undefined,
      category: undefined,
    };

    it('throws when the site does not exist', async () => {
      constructionSiteRepository.findOne.mockResolvedValue(null);

      await expect(service.findSiteStock(9999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('computes available stock as delivered minus confirmed and pending returns', async () => {
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
      } as ConstructionSite);

      const returnRepository = {
        find: jest.fn(),
      } as any;
      // findSiteStock resolves the Return repository through injection; the
      // test module provides it above, so reach it via the private token.
      const moduleReturnRepository = service as unknown as {
        returnRepository: typeof returnRepository;
      };
      moduleReturnRepository.returnRepository = returnRepository;

      exportRepository.find.mockResolvedValue([
        {
          exportItems: [{ product, exitedStock: 50 } as ExportItem],
        } as Export,
      ]);
      returnRepository.find.mockResolvedValue([
        {
          confirmed: true,
          returnItems: [{ product, returnedStock: 15 } as ReturnItem],
        } as Return,
        {
          confirmed: false,
          returnItems: [{ product, returnedStock: 5 } as ReturnItem],
        } as Return,
      ]);

      const result = await service.findSiteStock(1);

      expect(result.data).toHaveLength(1);
      expect(result.data[0].product.id).toBe(2);
      expect(result.data[0].totalLivre).toBe(50);
      expect(result.data[0].totalRetourne).toBe(15);
      expect(result.data[0].enAttenteRetour).toBe(5);
      expect(result.data[0].quantiteDisponible).toBe(30);
    });

    it('never reports negative availability', async () => {
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
      } as ConstructionSite);

      const returnRepository = { find: jest.fn() } as any;
      const moduleReturnRepository = service as unknown as {
        returnRepository: typeof returnRepository;
      };
      moduleReturnRepository.returnRepository = returnRepository;

      exportRepository.find.mockResolvedValue([
        {
          exportItems: [{ product, exitedStock: 10 } as ExportItem],
        } as Export,
      ]);
      returnRepository.find.mockResolvedValue([
        {
          confirmed: true,
          returnItems: [{ product, returnedStock: 20 } as ReturnItem],
        } as Return,
      ]);

      const result = await service.findSiteStock(1);

      expect(result.data).toHaveLength(1);
      expect(result.data[0].quantiteDisponible).toBe(0);
    });

    it('returns an empty list when the site has no confirmed export', async () => {
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
      } as ConstructionSite);

      const returnRepository = { find: jest.fn() } as any;
      const moduleReturnRepository = service as unknown as {
        returnRepository: typeof returnRepository;
      };
      moduleReturnRepository.returnRepository = returnRepository;

      exportRepository.find.mockResolvedValue([]);
      returnRepository.find.mockResolvedValue([]);

      const result = await service.findSiteStock(1);

      expect(result.data).toEqual([]);
    });
  });
});
