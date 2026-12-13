import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, ILike, Not, IsNull } from 'typeorm';
import { ConstructionSite } from './entities/construction-site.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { Product } from '../product-module/entities/product.entity';
import { CreateConstructionSiteDto } from './dto/create-construction-site.dto';
import { UpdateConstructionSiteDto } from './dto/update-construction-site.dto';
import { ListConstructionSiteDto } from './dto/list-construction-site.dto';
import { SiteProductDto } from './dto/site-product.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { Export } from 'src/import-export-module/entities/export.entity';
import { Return } from 'src/request-return-module/entities/return.entity';
import { ProductRequest } from 'src/request-return-module/entities/request.entity';
import {
  buildExcelBuffer,
  EXCEL_DATE_FORMAT,
} from 'src/common/utils/excel-export';

@Injectable()
export class ConstructionSiteService {
  constructor(
    @InjectRepository(ConstructionSite)
    private readonly constructionSiteRepository: Repository<ConstructionSite>,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    @InjectRepository(Export)
    private readonly exportRepository: Repository<Export>,
    @InjectRepository(Return)
    private readonly returnRepository: Repository<Return>,
    @InjectRepository(ProductRequest)
    private readonly productRequestRepository: Repository<ProductRequest>,
    private readonly configService: ConfigService,
  ) {}

  async create(
    createConstructionSiteDto: CreateConstructionSiteDto,
  ): Promise<SuccessResponse<ConstructionSite>> {
    const { managerId, ...siteData } = createConstructionSiteDto;

    const manager = await this.accountRepository.findOne({
      where: { id: managerId },
    });
    if (!manager) {
      throw new NotFoundException(`Compte avec l'ID ${managerId} introuvable`);
    }

    const constructionSite = this.constructionSiteRepository.create({
      ...siteData,
      manager,
    });
    const savedSite =
      await this.constructionSiteRepository.save(constructionSite);
    return successResponse(savedSite, 'Chantier créé avec succès');
  }

  async findAll(): Promise<SuccessResponse<ConstructionSite[]>> {
    const sites = await this.constructionSiteRepository.find({
      relations: ['manager'],
      order: { createdAt: 'DESC' },
    });
    return successResponse(sites, 'Chantiers récupérés avec succès');
  }

  /** Builds an .xlsx workbook containing every construction site. */
  async exportToExcel(): Promise<Buffer> {
    const sites = await this.constructionSiteRepository.find({
      relations: ['manager'],
      order: { name: 'ASC' },
    });

    return buildExcelBuffer({
      sheetName: 'Chantiers',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Nom', key: 'name', width: 34 },
        { header: 'Adresse', key: 'address', width: 34 },
        { header: 'Responsable', key: 'manager', width: 28 },
        {
          header: 'Date de création',
          key: 'createdAt',
          width: 20,
          numFmt: EXCEL_DATE_FORMAT,
        },
        {
          header: 'Date de modification',
          key: 'updatedAt',
          width: 20,
          numFmt: EXCEL_DATE_FORMAT,
        },
      ],
      rows: sites.map((site) => ({
        id: site.id,
        name: site.name,
        address: site.address ?? '',
        manager: site.manager
          ? `${site.manager.firstname} ${site.manager.lastname}`.trim()
          : '',
        createdAt: site.createdAt,
        updatedAt: site.updatedAt,
      })),
    });
  }

  async findFiltered(listConstructionSiteDto: ListConstructionSiteDto): Promise<
    SuccessResponse<{
      items: ConstructionSite[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listConstructionSiteDto.page ?? 1;
    let pageSize = listConstructionSiteDto.pageSize ?? maxPageSize;

    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }

    const where: any = {};

    if (listConstructionSiteDto.filters) {
      if (listConstructionSiteDto.filters.name) {
        where.name = ILike(`%${listConstructionSiteDto.filters.name}%`);
      }
      if (listConstructionSiteDto.filters.address) {
        where.address = ILike(`%${listConstructionSiteDto.filters.address}%`);
      }
      if (listConstructionSiteDto.filters.managerId) {
        where.manager = { id: listConstructionSiteDto.filters.managerId };
      }
    }

    const [items, total] = await this.constructionSiteRepository.findAndCount({
      where,
      relations: ['manager'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const lastPage = page * pageSize >= total;

    return successResponse(
      { items, total, page, pageSize, lastPage },
      'Chantiers récupérés avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<ConstructionSite>> {
    const site = await this.constructionSiteRepository.findOne({
      where: { id },
      relations: ['manager'],
    });
    if (!site) {
      throw new NotFoundException(`Chantier avec l'ID ${id} introuvable`);
    }
    return successResponse(site, 'Chantier récupéré avec succès');
  }

  async update(
    id: number,
    updateConstructionSiteDto: UpdateConstructionSiteDto,
  ): Promise<SuccessResponse<ConstructionSite>> {
    const site = await this.findOne(id);

    const { managerId, ...siteData } = updateConstructionSiteDto;

    if (managerId !== undefined) {
      const manager = await this.accountRepository.findOne({
        where: { id: managerId },
      });
      if (!manager) {
        throw new NotFoundException(
          `Compte avec l'ID ${managerId} introuvable`,
        );
      }
      (site.data as any).manager = manager;
    }

    Object.assign(site.data, siteData);
    const updatedSite = await this.constructionSiteRepository.save(site.data);
    return successResponse(updatedSite, 'Chantier mis à jour avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const site = await this.findOne(id);
    await this.constructionSiteRepository.remove(site.data);
    return successResponse(null, 'Chantier supprimé avec succès');
  }

  // ========== NEW METHODS ==========

  async getExportsBySiteId(
    id: number,
    page: number = 1,
    pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: Export[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    await this.findOne(id); // ensure site exists

    const limit = pageSize || this.configService.get<number>('PAGE_SIZE', 10);
    const [items, total] = await this.exportRepository.findAndCount({
      where: { constructionSite: { id } },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return successResponse(
      { items, total, page, pageSize: limit },
      'Exports récupérés avec succès',
    );
  }

  async getReturnsBySiteId(
    id: number,
    page: number = 1,
    pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: Return[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    await this.findOne(id);

    const limit = pageSize || this.configService.get<number>('PAGE_SIZE', 10);
    const [items, total] = await this.returnRepository.findAndCount({
      where: { constructionSite: { id } },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return successResponse(
      { items, total, page, pageSize: limit },
      'Retours récupérés avec succès',
    );
  }

  async getRequestsBySiteId(
    id: number,
    page: number = 1,
    pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: ProductRequest[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    await this.findOne(id);

    const limit = pageSize || this.configService.get<number>('PAGE_SIZE', 10);
    const [items, total] = await this.productRequestRepository.findAndCount({
      where: { constructionSite: { id } },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return successResponse(
      { items, total, page, pageSize: limit },
      'Demandes récupérées avec succès',
    );
  }

  // ========== MOBILE APP ENDPOINTS ==========
  // These endpoints are only protected by authentication (JwtAuthGuard),
  // no role-based permission is required.

  /**
   * Returns every construction site associated with the given account.
   *
   * When `manageAll` is true (i.e. the account has the
   * `MANAGE_ALL_CONSTRUCTION_SITES` permission), all construction sites are
   * returned instead of only the ones the account manages or exported to.
   *
   * Otherwise, a site is associated with an account when the account is the
   * site's manager, OR when the account created at least one export towards
   * that site (exports created from a request keep the request's account).
   */
  async findSitesByAccount(
    accountId: number,
    manageAll = false,
  ): Promise<SuccessResponse<ConstructionSite[]>> {
    if (manageAll) {
      const allSites = await this.constructionSiteRepository.find({
        relations: ['manager'],
        order: { createdAt: 'DESC' },
      });
      return successResponse(allSites, 'Chantiers récupérés avec succès');
    }

    const [managedSites, exportSites] = await Promise.all([
      this.constructionSiteRepository.find({
        where: { manager: { id: accountId } },
        relations: ['manager'],
        order: { createdAt: 'DESC' },
      }),
      this.exportRepository.find({
        where: {
          account: { id: accountId },
          constructionSite: Not(IsNull()),
        },
        relations: ['constructionSite', 'constructionSite.manager'],
      }),
    ]);

    // Merge both sources, keeping the first occurrence of each site.
    const seenIds = new Set<number>();
    const sites: ConstructionSite[] = [];

    for (const site of [...managedSites, ...exportSites.map((e) => e.constructionSite!)]) {
      if (site && !seenIds.has(site.id)) {
        seenIds.add(site.id);
        sites.push(site);
      }
    }

    return successResponse(sites, 'Chantiers récupérés avec succès');
  }

  /**
   * Returns every product that the given construction site "has".
   *
   * A site is considered to have a product when there is at least one
   * CONFIRMED export to that construction site containing the product in
   * its items. Each returned product carries the total quantity delivered
   * to the site through confirmed exports.
   */
  async findProductsBySite(siteId: number): Promise<
    SuccessResponse<SiteProductDto[]>
  > {
    await this.findOne(siteId); // ensure site exists

    const exports = await this.exportRepository.find({
      where: {
        constructionSite: { id: siteId },
        confirmed: true,
      },
      relations: ['exportItems', 'exportItems.product'],
    });

    // Aggregate quantities per product across all confirmed exports.
    const productMap = new Map<number, SiteProductDto>();

    for (const exportEntity of exports) {
      for (const item of exportEntity.exportItems ?? []) {
        const product = item.product;
        if (!product) continue;

        const existing = productMap.get(product.id);
        if (existing) {
          existing.quantiteLivre += Number(item.exitedStock);
        } else {
          productMap.set(product.id, {
            id: product.id,
            name: product.name,
            stock: Number(product.stock),
            minimumStock: Number(product.minimumStock),
            averagePrice: Number(product.averagePrice),
            unit: product.unit
              ? { id: product.unit.id, name: product.unit.name }
              : null,
            warehouse: product.warehouse
              ? { id: product.warehouse.id, name: product.warehouse.name }
              : null,
            category: product.category
              ? { id: product.category.id, name: product.category.name }
              : null,
            quantiteLivre: Number(item.exitedStock),
          });
        }
      }
    }

    return successResponse(
      [...productMap.values()],
      'Produits du chantier récupérés avec succès',
    );
  }

  /**
   * Returns the stock available for return on a construction site, per
   * product, for the mobile app's return screen.
   *
   * For each product delivered to the site through confirmed exports:
   *   - totalLivre      : total delivered through confirmed exports
   *   - totalRetourne   : total already returned through confirmed returns
   *   - enAttenteRetour : total in pending (not yet confirmed) returns
   *   - quantiteDisponible: totalLivre - totalRetourne - enAttenteRetour
   *
   * Only protected by authentication, no role-based permission required.
   */
  async findSiteStock(siteId: number): Promise<
    SuccessResponse<
      {
        product: Product;
        totalLivre: number;
        totalRetourne: number;
        enAttenteRetour: number;
        quantiteDisponible: number;
      }[]
    >
  > {
    await this.findOne(siteId); // ensure site exists

    const confirmedExports = await this.exportRepository.find({
      where: {
        constructionSite: { id: siteId },
        confirmed: true,
      },
      relations: ['exportItems', 'exportItems.product'],
    });

    const returns = await this.returnRepository.find({
      where: { constructionSite: { id: siteId } },
      relations: ['returnItems', 'returnItems.product'],
    });

    // Delivered quantities, aggregated per product across confirmed exports.
    const deliveredMap = new Map<number, { product: Product; total: number }>();

    for (const exportEntity of confirmedExports) {
      for (const item of exportEntity.exportItems ?? []) {
        const product = item.product;
        if (!product) continue;

        const existing = deliveredMap.get(product.id);
        if (existing) {
          existing.total += Number(item.exitedStock);
        } else {
          deliveredMap.set(product.id, {
            product,
            total: Number(item.exitedStock),
          });
        }
      }
    }

    // Returned / pending quantities, aggregated per product.
    const returnedMap = new Map<number, number>();
    const pendingMap = new Map<number, number>();

    for (const returnEntity of returns) {
      const isConfirmed = returnEntity.confirmed === true;
      for (const item of returnEntity.returnItems ?? []) {
        if (!item.product) continue;

        const qty = Number(item.returnedStock);
        if (isConfirmed) {
          returnedMap.set(
            item.product.id,
            (returnedMap.get(item.product.id) ?? 0) + qty,
          );
        } else {
          pendingMap.set(
            item.product.id,
            (pendingMap.get(item.product.id) ?? 0) + qty,
          );
        }
      }
    }

    const stock = [...deliveredMap.entries()].map(([productId, entry]) => {
      const totalLivre = entry.total;
      const totalRetourne = returnedMap.get(productId) ?? 0;
      const enAttenteRetour = pendingMap.get(productId) ?? 0;
      const quantiteDisponible = Math.max(
        0,
        totalLivre - totalRetourne - enAttenteRetour,
      );

      return {
        product: entry.product,
        totalLivre,
        totalRetourne,
        enAttenteRetour,
        quantiteDisponible,
      };
    });

    return successResponse(stock, 'Stock du chantier récupéré avec succès');
  }
}
