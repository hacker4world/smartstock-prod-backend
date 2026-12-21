import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, In } from 'typeorm';
import {
  ConstructionSite,
  ConstructionSiteStatus,
} from './entities/construction-site.entity';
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
import { normalizeLocation } from '../common/utils/location.util';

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
    const { managerIds, ...siteData } = createConstructionSiteDto;

    const managers = await this.resolveManagers(managerIds);

    const location = normalizeLocation(siteData);
    const constructionSite = this.constructionSiteRepository.create({
      ...siteData,
      ...location,
      managers,
      status: ConstructionSiteStatus.NOT_STARTED,
    });
    const savedSite =
      await this.constructionSiteRepository.save(constructionSite);
    return successResponse(savedSite, 'Chantier créé avec succès');
  }

  async findAll(): Promise<SuccessResponse<ConstructionSite[]>> {
    const sites = await this.constructionSiteRepository.find({
      relations: ['managers'],
      order: { createdAt: 'DESC' },
    });
    return successResponse(sites, 'Chantiers récupérés avec succès');
  }

  /** Builds an .xlsx workbook containing every construction site. */
  async exportToExcel(): Promise<Buffer> {
    const sites = await this.constructionSiteRepository.find({
      relations: ['managers'],
      order: { name: 'ASC' },
    });

    return buildExcelBuffer({
      sheetName: 'Chantiers',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Nom', key: 'name', width: 34 },
        { header: 'Adresse', key: 'address', width: 34 },
        { header: 'Responsables', key: 'managers', width: 36 },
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
        managers: (site.managers ?? [])
          .map((manager) =>
            `${manager.firstname} ${manager.lastname}`.trim(),
          )
          .filter(Boolean)
          .join(', '),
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

    const filters = listConstructionSiteDto.filters;

    const qb = this.constructionSiteRepository
      .createQueryBuilder('site')
      .leftJoinAndSelect('site.managers', 'manager')
      .orderBy('site.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    if (filters) {
      if (filters.name) {
        qb.andWhere('site.name LIKE :name', {
          name: `%${filters.name}%`,
        });
      }
      if (filters.address) {
        qb.andWhere('site.address LIKE :address', {
          address: `%${filters.address}%`,
        });
      }
      if (filters.managerId) {
        qb.andWhere(
          'EXISTS (SELECT 1 FROM construction_site_managers csm WHERE csm.constructionSiteId = site.id AND csm.managerId = :managerId)',
          { managerId: filters.managerId },
        );
      }
      if (filters.status) {
        qb.andWhere('site.status = :status', { status: filters.status });
      }
    }

    const [items, total] = await qb.getManyAndCount();

    const lastPage = page * pageSize >= total;

    return successResponse(
      { items, total, page, pageSize, lastPage },
      'Chantiers récupérés avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<ConstructionSite>> {
    const site = await this.constructionSiteRepository.findOne({
      where: { id },
      relations: ['managers'],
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

    const { managerIds, ...siteData } = updateConstructionSiteDto;

    if (managerIds !== undefined) {
      const managers = await this.resolveManagers(managerIds);
      (site.data as any).managers = managers;
    }

    const location = normalizeLocation(siteData, site.data);
    Object.assign(site.data, siteData, location);
    const updatedSite = await this.constructionSiteRepository.save(site.data);
    return successResponse(updatedSite, 'Chantier mis à jour avec succès');
  }

  /** Resolves every given account id, throwing when at least one is missing. */
  private async resolveManagers(managerIds: number[]): Promise<Account[]> {
    const uniqueIds = [...new Set(managerIds)];
    const managers = await this.accountRepository.find({
      where: { id: In(uniqueIds) },
    });

    const foundIds = new Set(managers.map((manager) => manager.id));
    const missingIds = uniqueIds.filter((id) => !foundIds.has(id));
    if (missingIds.length > 0) {
      throw new NotFoundException(
        `Compte(s) avec l'ID ${missingIds.join(', ')} introuvable(s)`,
      );
    }

    return managers;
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
   * Returns the construction sites managed by the given account.
   *
   * When `manageAll` is true (i.e. the account has the
   * `MANAGE_ALL_CONSTRUCTION_SITES` permission), all construction sites are
   * returned instead of only the ones the account manages.
   *
   * Otherwise, only sites whose managers include the given account are
   * returned.
   */
  async findSitesByAccount(
    accountId: number,
    manageAll = false,
  ): Promise<SuccessResponse<ConstructionSite[]>> {
    if (manageAll) {
      const allSites = await this.constructionSiteRepository.find({
        relations: ['managers'],
        order: { createdAt: 'DESC' },
      });
      return successResponse(allSites, 'Chantiers récupérés avec succès');
    }

    // Filter with an EXISTS subquery so the joined `managers` relation still
    // hydrates every manager of each matched site (not only the account).
    const managedSites = await this.constructionSiteRepository
      .createQueryBuilder('site')
      .leftJoinAndSelect('site.managers', 'manager')
      .where(
        'EXISTS (SELECT 1 FROM construction_site_managers csm WHERE csm.constructionSiteId = site.id AND csm.managerId = :accountId)',
        { accountId },
      )
      .orderBy('site.createdAt', 'DESC')
      .getMany();

    return successResponse(managedSites, 'Chantiers récupérés avec succès');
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
