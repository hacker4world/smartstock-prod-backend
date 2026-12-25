// src/import-export-module/export.service.ts
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import {
  Repository,
  ILike,
  Between,
  FindOptionsWhere,
  In,
  DeepPartial,
} from 'typeorm';
import { Export, ExportType } from './entities/export.entity';
import { ExportItem } from './entities/export-item.entity';
import { Product } from '../product-module/entities/product.entity';
import {
  deductProductStockFromWarehouse,
  getWarehouseStock,
  transferProductStock,
} from '../product-module/utils/warehouse-stock.util';
import { Warehouse } from '../configuration-module/entities/warehouse.entity';
import { ConstructionSite } from '../construction-site-module/entities/construction-site.entity';
import { CreateExportDto } from './dto/create-export.dto';
import { UpdateExportDto } from './dto/update-export.dto';
import { ListExportDto } from './dto/list-export.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { Account } from 'src/accounts-module/entities/account.entity';
import { NotificationsService } from 'src/notifications-module/notifications.service';
import { NotificationType } from 'src/notifications-module/enums/notification-type.enum';
import { PdfGenerationService } from 'src/common/document-generation/document-generation.service';
import {
  buildGroupedExcelBuffer,
  EXCEL_DATE_FORMAT,
  EXCEL_NUMBER_FORMAT,
} from 'src/common/utils/excel-export';

const EXPORT_RELATIONS = [
  'exportItems',
  'exportItems.product',
  'exportItems.warehouseStocks',
  'exportItems.warehouseStocks.warehouse',
  'fromWarehouse',
  'warehouse',
  'constructionSite',
  'account',
];

type ExportItemInput = {
  productId: number;
  exitedStock: number;
  warehouseStocks?: Array<{ warehouseId: number; exitedStock: number }>;
};

type ExportItemWithPriceInput = ExportItemInput & { unitPrice: number };

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  constructor(
    @InjectRepository(Export)
    private readonly exportRepository: Repository<Export>,
    @InjectRepository(ExportItem)
    private readonly exportItemRepository: Repository<ExportItem>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Warehouse)
    private readonly warehouseRepository: Repository<Warehouse>,
    @InjectRepository(ConstructionSite)
    private readonly constructionSiteRepository: Repository<ConstructionSite>,
    private readonly configService: ConfigService,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    private readonly notificationsService: NotificationsService,
    private readonly documentService: PdfGenerationService,
  ) {}

  /** Loads a product with its per-warehouse stock associations. */
  private async getProductWithWarehouses(productId: number): Promise<Product> {
    const product = await this.productRepository.findOne({
      where: { id: productId },
      relations: ['warehouseStocks'],
    });
    if (!product) {
      throw new NotFoundException(
        `Produit avec l'ID ${productId} introuvable`,
      );
    }
    return product;
  }

  /**
   * Validates that both depots of an internal warehouse-to-warehouse export
   * exist and are distinct.
   */
  private async validateWarehousePair(
    fromWarehouseId?: number,
    warehouseId?: number,
  ): Promise<{ fromWarehouse: Warehouse; warehouse: Warehouse }> {
    if (!fromWarehouseId) {
      throw new BadRequestException(
        'Le dépôt source est requis pour une exportation de type "to-warehouse"',
      );
    }
    if (!warehouseId) {
      throw new BadRequestException(
        'Le dépôt de destination est requis pour une exportation de type "to-warehouse"',
      );
    }
    if (Number(fromWarehouseId) === Number(warehouseId)) {
      throw new BadRequestException(
        'Le dépôt source et le dépôt de destination doivent être différents',
      );
    }

    const [fromWarehouse, warehouse] = await Promise.all([
      this.warehouseRepository.findOne({
        where: { id: fromWarehouseId },
      }),
      this.warehouseRepository.findOne({
        where: { id: warehouseId },
      }),
    ]);

    if (!fromWarehouse) {
      throw new NotFoundException(
        `Dépôt source avec l'ID ${fromWarehouseId} introuvable`,
      );
    }
    if (!warehouse) {
      throw new NotFoundException(
        `Dépôt de destination avec l'ID ${warehouseId} introuvable`,
      );
    }

    return { fromWarehouse, warehouse };
  }

  /**
   * Validates export items against the current per-warehouse product stock:
   * - to-warehouse: both depots must be linked to every product and the
   *   source depot must hold enough stock to transfer the item total;
   * - to-construction-site / external: every item must specify the exited
   *   quantity per linked warehouse, the allocations must sum to the item
   *   total and each warehouse must hold enough stock.
   */
  private async validateExportItems(
    items: ExportItemInput[],
    exportType: ExportType,
    fromWarehouseId?: number,
    warehouseId?: number,
  ): Promise<void> {
    if (items.length === 0) return;

    const isTransfer = exportType === ExportType.TO_WAREHOUSE;
    let fromWarehouse: Warehouse | undefined;
    let destinationWarehouse: Warehouse | undefined;

    if (isTransfer) {
      const pair = await this.validateWarehousePair(
        fromWarehouseId,
        warehouseId,
      );
      fromWarehouse = pair.fromWarehouse;
      destinationWarehouse = pair.warehouse;
    }

    const productCache = new Map<number, Product>();
    const warehouseCache = new Map<number, Warehouse>();

    const loadProduct = async (productId: number): Promise<Product> => {
      let product = productCache.get(productId);
      if (!product) {
        product = await this.getProductWithWarehouses(productId);
        productCache.set(productId, product);
      }
      return product;
    };

    const loadWarehouse = async (warehouseIdToLoad: number): Promise<Warehouse> => {
      let warehouse = warehouseCache.get(warehouseIdToLoad);
      if (!warehouse) {
        const found = await this.warehouseRepository.findOne({
          where: { id: warehouseIdToLoad },
        });
        if (!found) {
          throw new NotFoundException(
            `Entrepôt avec l'ID ${warehouseIdToLoad} introuvable`,
          );
        }
        warehouse = found;
        warehouseCache.set(warehouseIdToLoad, warehouse);
      }
      return warehouse;
    };

    if (isTransfer) {
      // Aggregate requested quantities per product so duplicated product rows
      // cannot bypass the stock validation.
      const requestedByProduct = new Map<number, number>();
      for (const item of items) {
        const productId = Number(item.productId);
        const quantity = Number(item.exitedStock);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          const product = await loadProduct(productId);
          throw new BadRequestException(
            `La quantité sortie pour le produit "${product.name}" doit être supérieure à zéro`,
          );
        }
        requestedByProduct.set(
          productId,
          (requestedByProduct.get(productId) ?? 0) + quantity,
        );
      }

      for (const [productId, requestedQty] of requestedByProduct) {
        const product = await loadProduct(productId);
        const fromStock = getWarehouseStock(product, fromWarehouse!.id);
        const toStock = getWarehouseStock(product, destinationWarehouse!.id);

        if (fromStock === null) {
          throw new BadRequestException(
            `Le produit "${product.name}" n'est pas associé au dépôt source "${fromWarehouse!.name}"`,
          );
        }
        if (toStock === null) {
          throw new BadRequestException(
            `Le produit "${product.name}" n'est pas associé au dépôt de destination "${destinationWarehouse!.name}"`,
          );
        }
        if (fromStock < requestedQty) {
          throw new BadRequestException(
            `Stock insuffisant dans le dépôt source "${fromWarehouse!.name}" pour le produit "${product.name}". ` +
              `Stock actuel: ${fromStock}, quantité demandée: ${requestedQty}`,
          );
        }
      }
      return;
    }

    // Construction-site / external exports: validate the per-warehouse split.
    // Accumulate allocations per product + warehouse across duplicate product
    // rows so the same warehouse stock cannot be over-allocated.
    const allocatedByProduct = new Map<number, Map<number, number>>();

    for (const item of items) {
      const productId = Number(item.productId);
      const exitedStock = Number(item.exitedStock);
      const product = await loadProduct(productId);

      if (!Number.isFinite(exitedStock) || exitedStock <= 0) {
        throw new BadRequestException(
          `La quantité sortie pour le produit "${product.name}" doit être supérieure à zéro`,
        );
      }

      const allocations = item.warehouseStocks ?? [];
      if (allocations.length === 0) {
        throw new BadRequestException(
          `Veuillez préciser la quantité sortie par dépôt pour le produit "${product.name}"`,
        );
      }

      let productAllocations = allocatedByProduct.get(productId);
      if (!productAllocations) {
        productAllocations = new Map<number, number>();
        allocatedByProduct.set(productId, productAllocations);
      }

      const seenWarehouseIds = new Set<number>();
      let allocatedSum = 0;

      for (const entry of allocations) {
        const entryWarehouseId = Number(entry.warehouseId);
        const amount = Number(entry.exitedStock);

        if (!entryWarehouseId) {
          throw new BadRequestException(
            `Le dépôt est requis pour la quantité sortie du produit "${product.name}"`,
          );
        }
        if (seenWarehouseIds.has(entryWarehouseId)) {
          throw new BadRequestException(
            `Le dépôt avec l'ID ${entryWarehouseId} est présent plusieurs fois pour le produit "${product.name}"`,
          );
        }
        seenWarehouseIds.add(entryWarehouseId);

        if (!Number.isFinite(amount) || amount <= 0) {
          throw new BadRequestException(
            `La quantité sortie par dépôt pour le produit "${product.name}" doit être supérieure à zéro`,
          );
        }

        const warehouse = await loadWarehouse(entryWarehouseId);
        const warehouseStock = getWarehouseStock(product, entryWarehouseId);
        if (warehouseStock === null) {
          throw new BadRequestException(
            `Le produit "${product.name}" n'est pas associé au dépôt "${warehouse.name}"`,
          );
        }

        const alreadyAllocated =
          productAllocations.get(entryWarehouseId) ?? 0;
        const totalRequested = alreadyAllocated + amount;
        if (totalRequested > warehouseStock) {
          throw new BadRequestException(
            `Stock insuffisant dans le dépôt "${warehouse.name}" pour le produit "${product.name}". ` +
              `Stock actuel: ${warehouseStock}, quantité demandée: ${totalRequested}`,
          );
        }

        productAllocations.set(entryWarehouseId, totalRequested);
        allocatedSum += amount;
      }

      if (Math.abs(allocatedSum - exitedStock) > 0.001) {
        throw new BadRequestException(
          `La somme des quantités par dépôt (${allocatedSum}) doit être égale à la quantité sortie (${exitedStock}) pour le produit "${product.name}"`,
        );
      }
    }
  }

  /** Builds nested export item entities, including per-warehouse splits for site/external exports. */
  private buildExportItems(
    items: ExportItemWithPriceInput[],
    exportType: ExportType,
  ): DeepPartial<ExportItem>[] {
    const keepWarehouseStocks = exportType !== ExportType.TO_WAREHOUSE;
    return items.map((item) => ({
      product: { id: Number(item.productId) } as any,
      exitedStock: item.exitedStock,
      unitPrice: item.unitPrice,
      ...(keepWarehouseStocks && item.warehouseStocks?.length
        ? {
            warehouseStocks: item.warehouseStocks.map((entry) => ({
              warehouse: { id: Number(entry.warehouseId) } as any,
              exitedStock: entry.exitedStock,
            })),
          }
        : {}),
    }));
  }

  /** Builds a grouped .xlsx workbook containing every export and its product items. */
  async exportToExcel(): Promise<Buffer> {
    const exports = await this.exportRepository.find({
      relations: [
        'fromWarehouse',
        'warehouse',
        'constructionSite',
        'account',
        'exportItems',
        'exportItems.product',
        'exportItems.warehouseStocks',
        'exportItems.warehouseStocks.warehouse',
      ],
      order: { createdAt: 'DESC' },
    });

    const exportTypeLabels: Record<ExportType, string> = {
      [ExportType.TO_WAREHOUSE]: 'Vers dépôt',
      [ExportType.TO_CONSTRUCTION_SITE]: 'Vers chantier',
      [ExportType.EXTERNAL]: 'Externe',
    };

    return buildGroupedExcelBuffer({
      sheetName: 'Sorties',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Date', key: 'date', width: 18, numFmt: 'dd/mm/yyyy' },
        { header: 'Statut', key: 'confirmed', width: 14 },
        { header: 'Type', key: 'exportType', width: 16 },
        { header: 'Dépôt source', key: 'fromWarehouse', width: 22 },
        { header: 'Dépôt destination', key: 'warehouse', width: 22 },
        { header: 'Chantier', key: 'constructionSite', width: 24 },
        { header: 'Entreprise', key: 'entrepriseName', width: 22 },
        { header: 'Client', key: 'clientName', width: 22 },
        { header: 'Matricule voiture', key: 'matriculeFiscale', width: 20 },
        { header: 'Adresse', key: 'address', width: 26 },
        { header: 'Avec transporteur', key: 'withTransporter', width: 18 },
        { header: 'Transporteur', key: 'transporterName', width: 22 },
        {
          header: 'Matricule transporteur',
          key: 'transporterMatricule',
          width: 22,
        },
        { header: 'Compte', key: 'account', width: 22 },
        { header: 'Observation', key: 'observation', width: 28 },
        { header: 'Nb produits', key: 'itemCount', width: 12 },
        { header: 'Produit', key: 'product', width: 32 },
        { header: 'Dépôt de sortie', key: 'itemWarehouse', width: 22 },
        {
          header: 'Quantité sortie',
          key: 'exitedStock',
          width: 16,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
        {
          header: 'Prix unitaire',
          key: 'unitPrice',
          width: 16,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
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
      groups: exports.map((exp) => ({
        row: {
          id: exp.id,
          date: exp.date ? new Date(exp.date) : '',
          confirmed: exp.confirmed ? 'Confirmée' : 'En attente',
          exportType: exportTypeLabels[exp.exportType] ?? exp.exportType ?? '',
          fromWarehouse: exp.fromWarehouse?.name ?? '',
          warehouse: exp.warehouse?.name ?? '',
          constructionSite:
            exp.constructionSite?.name ?? exp.constructionSiteName ?? '',
          entrepriseName: exp.entrepriseName ?? '',
          clientName: exp.clientName ?? '',
          matriculeFiscale: exp.matriculeFiscale ?? '',
          address: exp.address ?? '',
          withTransporter: exp.withTransporter ? 'Oui' : 'Non',
          transporterName: exp.transporterName ?? '',
          transporterMatricule: exp.transporterMatricule ?? '',
          account: exp.account
            ? `${exp.account.firstname} ${exp.account.lastname}`
            : '',
          observation: exp.observation ?? '',
          itemCount: exp.exportItems?.length ?? 0,
          product: '',
          itemWarehouse: '',
          exitedStock: '',
          unitPrice: '',
          createdAt: exp.createdAt,
          updatedAt: exp.updatedAt,
        },
        children: (exp.exportItems ?? []).flatMap((item) => {
          const stocks = item.warehouseStocks ?? [];
          const base = {
            id: '',
            date: '',
            confirmed: '',
            exportType: '',
            fromWarehouse: '',
            warehouse: '',
            constructionSite: '',
            entrepriseName: '',
            clientName: '',
            matriculeFiscale: '',
            address: '',
            withTransporter: '',
            transporterName: '',
            transporterMatricule: '',
            account: '',
            observation: '',
            itemCount: '',
            product: item.product?.name ?? '',
            itemWarehouse: '',
            unitPrice: Number(item.unitPrice),
            createdAt: '',
            updatedAt: '',
          };

          if (stocks.length === 0) {
            return [
              {
                ...base,
                exitedStock: Number(item.exitedStock),
              },
            ];
          }

          return stocks.map((entry) => ({
            ...base,
            itemWarehouse: entry.warehouse?.name ?? '',
            exitedStock: Number(entry.exitedStock),
          }));
        }),
      })),
    });
  }

  async create(
    createExportDto: CreateExportDto,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Export>> {
    // Validate products, stock availability and warehouse associations.
    // For to-warehouse exports both source and destination depots must be
    // linked to every product; for site/external exports every item must
    // specify its exited quantity per linked warehouse.
    if (
      createExportDto.exportType === ExportType.TO_WAREHOUSE &&
      !createExportDto.exportItems?.length
    ) {
      await this.validateWarehousePair(
        createExportDto.fromWarehouseId,
        createExportDto.warehouseId,
      );
    }

    await this.validateExportItems(
      createExportDto.exportItems ?? [],
      createExportDto.exportType,
      createExportDto.fromWarehouseId,
      createExportDto.warehouseId,
    );

    // Validate construction site if exportType is to-construction-site
    if (
      createExportDto.exportType === ExportType.TO_CONSTRUCTION_SITE &&
      !createExportDto.constructionSiteId
    ) {
      throw new BadRequestException(
        'Un chantier est requis pour une exportation de type "to-construction-site"',
      );
    }

    let constructionSiteName: string | null = null;
    if (createExportDto.constructionSiteId) {
      const constructionSite = await this.constructionSiteRepository.findOne({
        where: { id: createExportDto.constructionSiteId },
      });
      if (!constructionSite) {
        throw new NotFoundException(
          `Chantier avec l'ID ${createExportDto.constructionSiteId} introuvable`,
        );
      }
      constructionSiteName = constructionSite.name;
    }

    const account = await this.accountRepository.findOne({
      where: { id: createExportDto.accountId },
    });
    if (!account) {
      throw new NotFoundException(
        `Compte avec l'ID ${createExportDto.accountId} introuvable`,
      );
    }

    // Determine withTransporter and transporter fields
    let withTransporter = false;
    let transporterName: string | undefined = undefined;
    let transporterMatricule: string | undefined = undefined;

    if (
      createExportDto.exportType === ExportType.TO_WAREHOUSE ||
      createExportDto.exportType === ExportType.TO_CONSTRUCTION_SITE
    ) {
      withTransporter = true;
      transporterName = createExportDto.transporterName ?? undefined;
      transporterMatricule = createExportDto.transporterMatricule ?? undefined;
    } else if (createExportDto.exportType === ExportType.EXTERNAL) {
      withTransporter = createExportDto.withTransporter ?? false;
      if (withTransporter) {
        transporterName = createExportDto.transporterName ?? undefined;
        transporterMatricule =
          createExportDto.transporterMatricule ?? undefined;
      }
    }

    // Build the entity data with explicit DeepPartial<Export> type
    // to avoid excess property checking issues
    const exportData: DeepPartial<Export> = {
      date: createExportDto.date, // string — TypeORM converts it, matching ImportService pattern
      observation: createExportDto.observation,
      shippingMethod: createExportDto.shippingMethod,
      confirmed: false,
      exportType: createExportDto.exportType,
      fromWarehouse: createExportDto.fromWarehouseId
        ? ({ id: createExportDto.fromWarehouseId } as any)
        : undefined,
      warehouse: createExportDto.warehouseId
        ? ({ id: createExportDto.warehouseId } as any)
        : undefined, // ← undefined instead of null
      constructionSite: createExportDto.constructionSiteId
        ? ({ id: createExportDto.constructionSiteId } as any)
        : undefined, // ← undefined instead of null
      constructionSiteName,
      entrepriseName: createExportDto.entrepriseName ?? undefined,
      address: createExportDto.address ?? undefined,
      matriculeFiscale: createExportDto.matriculeFiscale ?? undefined,
      clientName: createExportDto.clientName ?? undefined,
      withTransporter,
      transporterName,
      transporterMatricule,
      account: { id: createExportDto.accountId } as any,
      exportItems: createExportDto.exportItems
        ? this.buildExportItems(
            createExportDto.exportItems,
            createExportDto.exportType,
          )
        : undefined,
    };

    const exportEntity = this.exportRepository.create(exportData);
    const savedExport = await this.exportRepository.save(exportEntity);

    this.notificationsService
      .create(
        {
          message: `Nouvelle exportation créée le ${new Date(savedExport.date).toLocaleDateString()}`,
          type: NotificationType.NEW_EXPORT,
        },
        actorAccountId,
      )
      .catch(() => {});

    const exportWithRelations = (await this.exportRepository.findOne({
      where: { id: savedExport.id } as FindOptionsWhere<Export>,
      relations: EXPORT_RELATIONS,
    })) as Export;

    return successResponse(
      exportWithRelations,
      'Exportation créée avec succès',
    );
  }

  async findAll(): Promise<SuccessResponse<Export[]>> {
    const exports = await this.exportRepository.find({
      relations: EXPORT_RELATIONS,
      order: { createdAt: 'DESC' },
    });
    return successResponse(exports, 'Exportations récupérées avec succès');
  }

  async findFiltered(listExportDto: ListExportDto): Promise<
    SuccessResponse<{
      items: Export[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listExportDto.page ?? 1;
    let pageSize = listExportDto.pageSize ?? maxPageSize;

    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }

    const where: FindOptionsWhere<Export> = {};

    if (listExportDto.filters) {
      if (listExportDto.filters.accountId) {
        where.account = { id: listExportDto.filters.accountId } as any;
      }

      if (listExportDto.filters.observation) {
        where.observation = ILike(`%${listExportDto.filters.observation}%`);
      }

      if (listExportDto.filters.exportType) {
        where.exportType = listExportDto.filters.exportType;
      }

      if (listExportDto.filters.warehouseId) {
        where.warehouse = {
          id: listExportDto.filters.warehouseId,
        } as any;
      }

      if (listExportDto.filters.fromWarehouseId) {
        where.fromWarehouse = {
          id: listExportDto.filters.fromWarehouseId,
        } as any;
      }

      if (listExportDto.filters.constructionSiteId) {
        where.constructionSite = {
          id: listExportDto.filters.constructionSiteId,
        } as any;
      }

      if (listExportDto.filters.confirmed !== undefined) {
        where.confirmed = listExportDto.filters.confirmed;
      }

      if (listExportDto.filters.dateFrom && listExportDto.filters.dateTo) {
        where.date = Between(
          new Date(listExportDto.filters.dateFrom),
          new Date(listExportDto.filters.dateTo),
        );
      } else if (listExportDto.filters.dateFrom) {
        where.date = Between(
          new Date(listExportDto.filters.dateFrom),
          new Date('9999-12-31'),
        );
      } else if (listExportDto.filters.dateTo) {
        where.date = Between(
          new Date('1970-01-01'),
          new Date(listExportDto.filters.dateTo),
        );
      }

      // --- Item-level filters ---
      const exportItemWhere: FindOptionsWhere<ExportItem> = {};

      if (listExportDto.filters.productId) {
        exportItemWhere.product = {
          id: listExportDto.filters.productId,
        } as any;
      }

      if (Object.keys(exportItemWhere).length > 0) {
        const matchingItems = await this.exportItemRepository.find({
          where: exportItemWhere,
          relations: ['export'],
        });

        const matchingExportIds = [
          ...new Set(matchingItems.map((item) => item.export.id)),
        ];

        if (matchingExportIds.length === 0) {
          return successResponse(
            { items: [], total: 0, page, pageSize, lastPage: true },
            'Exportations récupérées avec succès',
          );
        }

        (where as any).id = In(matchingExportIds);
      }
    }

    const [items, total] = await this.exportRepository.findAndCount({
      where,
      relations: EXPORT_RELATIONS,
      skip: (page - 1) * pageSize,
      take: pageSize,
      order: { createdAt: 'DESC' },
    });

    const lastPage = page * pageSize >= total;

    return successResponse(
      { items, total, page, pageSize, lastPage },
      'Exportations récupérées avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<Export>> {
    const exportEntity = await this.exportRepository.findOne({
      where: { id } as FindOptionsWhere<Export>,
      relations: EXPORT_RELATIONS,
    });
    if (!exportEntity) {
      throw new NotFoundException(`Exportation avec l'ID ${id} introuvable`);
    }
    return successResponse(exportEntity, 'Exportation récupérée avec succès');
  }

  async update(
    id: number,
    updateExportDto: UpdateExportDto,
  ): Promise<SuccessResponse<Export>> {
    const result = await this.findOne(id);
    const exportEntity = result.data;

    // Prevent updating a confirmed export
    if (exportEntity.confirmed) {
      throw new ConflictException(
        'Impossible de modifier une exportation déjà confirmée',
      );
    }

    // Update scalar fields
    if (updateExportDto.date !== undefined) {
      exportEntity.date = new Date(updateExportDto.date);
    }
    if (updateExportDto.observation !== undefined) {
      exportEntity.observation = updateExportDto.observation;
    }
    if (updateExportDto.shippingMethod !== undefined) {
      exportEntity.shippingMethod = updateExportDto.shippingMethod;
    }
    if (updateExportDto.exportType !== undefined) {
      exportEntity.exportType = updateExportDto.exportType;
    }

    // Update warehouses
    if (updateExportDto.fromWarehouseId !== undefined) {
      exportEntity.fromWarehouse = {
        id: updateExportDto.fromWarehouseId,
      } as any;
    }
    if (updateExportDto.warehouseId !== undefined) {
      exportEntity.warehouse = { id: updateExportDto.warehouseId } as any;
    }

    // Update construction site
    if (updateExportDto.constructionSiteId !== undefined) {
      const constructionSite = await this.constructionSiteRepository.findOne({
        where: { id: updateExportDto.constructionSiteId },
      });
      if (!constructionSite) {
        throw new NotFoundException(
          `Chantier avec l'ID ${updateExportDto.constructionSiteId} introuvable`,
        );
      }
      exportEntity.constructionSite = constructionSite;
      exportEntity.constructionSiteName = constructionSite.name;
    }

    // Update external fields
    if (updateExportDto.entrepriseName !== undefined) {
      exportEntity.entrepriseName = updateExportDto.entrepriseName;
    }
    if (updateExportDto.address !== undefined) {
      exportEntity.address = updateExportDto.address;
    }
    if (updateExportDto.matriculeFiscale !== undefined) {
      exportEntity.matriculeFiscale = updateExportDto.matriculeFiscale;
    }
    if (updateExportDto.clientName !== undefined) {
      exportEntity.clientName = updateExportDto.clientName;
    }

    // Update transporter fields
    if (updateExportDto.withTransporter !== undefined) {
      exportEntity.withTransporter = updateExportDto.withTransporter;
    }
    if (updateExportDto.transporterName !== undefined) {
      exportEntity.transporterName = updateExportDto.transporterName;
    }
    if (updateExportDto.transporterMatricule !== undefined) {
      exportEntity.transporterMatricule = updateExportDto.transporterMatricule;
    }

    // Validate the resulting export configuration (type, warehouses and
    // items) against current per-warehouse stock before persisting.
    const effectiveType = updateExportDto.exportType ?? exportEntity.exportType;
    const effectiveFromWarehouseId =
      updateExportDto.fromWarehouseId ??
      exportEntity.fromWarehouse?.id ??
      undefined;
    const effectiveWarehouseId =
      updateExportDto.warehouseId ?? exportEntity.warehouse?.id ?? undefined;
    const effectiveItems =
      updateExportDto.exportItems !== undefined
        ? updateExportDto.exportItems
        : (exportEntity.exportItems ?? []).map((item) => ({
            productId: item.product.id,
            exitedStock: Number(item.exitedStock),
            warehouseStocks: (item.warehouseStocks ?? []).map((entry) => ({
              warehouseId: Number(entry.warehouse?.id ?? entry.warehouseId),
              exitedStock: Number(entry.exitedStock),
            })),
          }));

    if (
      effectiveType === ExportType.TO_WAREHOUSE &&
      effectiveItems.length === 0
    ) {
      await this.validateWarehousePair(
        effectiveFromWarehouseId,
        effectiveWarehouseId,
      );
    }

    await this.validateExportItems(
      effectiveItems,
      effectiveType,
      effectiveFromWarehouseId,
      effectiveWarehouseId,
    );

    // Handle export items update
    if (updateExportDto.exportItems !== undefined) {
      // Remove old items
      if (exportEntity.exportItems?.length > 0) {
        await this.exportItemRepository.remove(exportEntity.exportItems);
      }

      // Set new items
      exportEntity.exportItems = this.buildExportItems(
        updateExportDto.exportItems,
        effectiveType,
      ).map((item) => this.exportItemRepository.create(item));
    }

    await this.exportRepository.save(exportEntity);

    // Reload so the response includes the freshly saved per-warehouse rows
    // (with their warehouse relation) for the details view.
    const updatedExport = await this.findOne(id);
    return successResponse(
      updatedExport.data,
      'Exportation mise à jour avec succès',
    );
  }

  async confirm(
    id: number,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Export>> {
    const result = await this.findOne(id);
    const exportEntity = result.data;

    if (exportEntity.confirmed) {
      throw new ConflictException('Cette exportation est déjà confirmée');
    }

    if (!exportEntity.exportItems || exportEntity.exportItems.length === 0) {
      throw new BadRequestException(
        'Impossible de confirmer une exportation sans articles',
      );
    }

    const isTransfer = exportEntity.exportType === ExportType.TO_WAREHOUSE;
    const fromWarehouseId = exportEntity.fromWarehouse?.id;
    const warehouseId = exportEntity.warehouse?.id;

    // Phase 1: Validation — check stock sufficiency (and warehouse links for
    // internal transfers) for ALL items before mutating any stock.
    await this.validateExportItems(
      exportEntity.exportItems.map((item) => ({
        productId: item.product.id,
        exitedStock: Number(item.exitedStock),
        warehouseStocks: (item.warehouseStocks ?? []).map((entry) => ({
          warehouseId: Number(entry.warehouse?.id ?? entry.warehouseId),
          exitedStock: Number(entry.exitedStock),
        })),
      })),
      exportEntity.exportType,
      fromWarehouseId,
      warehouseId,
    );

    // Phase 2: Apply stock changes — all checks passed.
    for (const item of exportEntity.exportItems) {
      const productId = item.product.id;
      const quantity = Number(item.exitedStock);
      const product = await this.getProductWithWarehouses(productId);

      if (isTransfer) {
        const moved = transferProductStock(
          product,
          fromWarehouseId!,
          warehouseId!,
          quantity,
        );
        if (!moved) {
          throw new BadRequestException(
            `Impossible de transférer le stock du produit "${product.name}" entre les dépôts sélectionnés`,
          );
        }
        await this.productRepository.save(product);
      } else {
        const minimumStock = Number(product.minimumStock);

        // Deduct the specified quantity from each selected warehouse.
        for (const entry of item.warehouseStocks ?? []) {
          const entryWarehouseId = Number(
            entry.warehouse?.id ?? entry.warehouseId,
          );
          const deducted = deductProductStockFromWarehouse(
            product,
            entryWarehouseId,
            Number(entry.exitedStock),
          );
          if (!deducted) {
            throw new BadRequestException(
              `Impossible de déduire le stock du produit "${product.name}" du dépôt #${entryWarehouseId}`,
            );
          }
        }

        const newStock = Number(product.stock);
        await this.productRepository.save(product);

        // Alert when the confirmed export leaves the product out of stock
        // or below its minimum threshold.
        if (newStock <= 0 || newStock < minimumStock) {
          this.notificationsService
            .createStockAlert(
              {
                productId: product.id,
                productName: product.name,
                stock: newStock,
                minimumStock,
              },
              actorAccountId,
            )
            .catch(() => {});
        }
      }
    }

    try {
      const generatedDocument =
        exportEntity.exportType == ExportType.EXTERNAL
          ? await this.documentService.generateBonDeLivraisonForSortie(
              exportEntity,
            )
          : await this.documentService.generateFicheExpeditionForSortie(
              exportEntity,
            );

      exportEntity.ficheExpedition = generatedDocument.filename;
    } catch (error) {
      this.logger.error(
        `Échec de la génération du document pour l'exportation ${exportEntity.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    exportEntity.confirmed = true;
    const confirmedExport = await this.exportRepository.save(exportEntity);

    this.notificationsService
      .create(
        {
          message: `Exportation confirmée le ${new Date(confirmedExport.date).toLocaleDateString()}`,
          type: NotificationType.EXPORT_CONFIRMED,
        },
        actorAccountId,
      )
      .catch(() => {});

    return successResponse(
      confirmedExport,
      'Exportation confirmée avec succès',
    );
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const result = await this.findOne(id);
    const exportEntity = result.data;

    await this.exportRepository.remove(exportEntity);
    return successResponse(null, 'Exportation supprimée avec succès');
  }

  async generateDocument(id: number) {
    const exportEntity = await this.exportRepository.findOne({
      where: { id },
      relations: EXPORT_RELATIONS,
    });

    try {
      await this.documentService.generateFicheExpeditionForSortie(
        exportEntity!,
      );
    } catch (error) {
      this.logger.error(
        `Échec de la génération du document pour l'exportation ${id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
