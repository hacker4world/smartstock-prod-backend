// src/import-export-module/import.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, ILike, Between, FindOptionsWhere, In } from 'typeorm';
import { Import } from './entities/import.entity';
import { ImportItem } from './entities/import-item.entity';
import { Product } from '../product-module/entities/product.entity';
import { ProductWarehouse } from '../product-module/entities/product-warehouse.entity';
import { Warehouse } from '../configuration-module/entities/warehouse.entity';
import { addProductStock } from '../product-module/utils/warehouse-stock.util';
import { CreateImportDto } from './dto/create-import.dto';
import { UpdateImportDto } from './dto/update-import.dto';
import { ListImportDto } from './dto/list-import.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { NotificationsService } from 'src/notifications-module/notifications.service';
import { NotificationType } from 'src/notifications-module/enums/notification-type.enum';
import {
  buildGroupedExcelBuffer,
  EXCEL_DATE_FORMAT,
  EXCEL_NUMBER_FORMAT,
} from 'src/common/utils/excel-export';

const IMPORT_RELATIONS = [
  'importItems',
  'importItems.product',
  'importItems.warehouseStocks',
  'importItems.warehouseStocks.warehouse',
  'supplier',
  'manufacturer',
  'account',
];

type ImportItemInput = {
  productId: number;
  unitPrice: number;
  warehouseStocks: Array<{ warehouseId: number; enteredStock: number }>;
};

@Injectable()
export class ImportService {
  constructor(
    @InjectRepository(Import)
    private readonly importRepository: Repository<Import>,
    @InjectRepository(ImportItem)
    private readonly importItemRepository: Repository<ImportItem>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(ProductWarehouse)
    private readonly productWarehouseRepository: Repository<ProductWarehouse>,
    @InjectRepository(Warehouse)
    private readonly warehouseRepository: Repository<Warehouse>,
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /**
   * Ensures every item references an existing product and each of its
   * per-warehouse stock entries references an existing warehouse linked to
   * that product (without duplicate warehouse entries).
   */
  private async validateImportItems(items: ImportItemInput[]): Promise<void> {
    const productCache = new Map<number, Product>();
    const warehouseCache = new Map<number, Warehouse>();

    for (const item of items) {
      const productId = Number(item.productId);

      let product = productCache.get(productId);
      if (!product) {
        const foundProduct = await this.productRepository.findOne({
          where: { id: productId },
          relations: ['warehouseStocks'],
        });
        if (!foundProduct) {
          throw new NotFoundException(
            `Produit avec l'ID ${item.productId} introuvable`,
          );
        }
        product = foundProduct;
        productCache.set(productId, product);
      }

      if (!item.warehouseStocks || item.warehouseStocks.length === 0) {
        throw new BadRequestException(
          `Au moins un dépôt avec un stock entré est requis pour le produit "${product.name}"`,
        );
      }

      const seenWarehouseIds = new Set<number>();
      let totalEnteredStock = 0;

      for (const entry of item.warehouseStocks) {
        const warehouseId = Number(entry.warehouseId);
        const enteredStock = Number(entry.enteredStock);

        if (seenWarehouseIds.has(warehouseId)) {
          throw new BadRequestException(
            `Le dépôt avec l'ID ${entry.warehouseId} est présent plusieurs fois pour le produit "${product.name}"`,
          );
        }
        seenWarehouseIds.add(warehouseId);

        if (!Number.isFinite(enteredStock) || enteredStock <= 0) {
          throw new BadRequestException(
            `Le stock entré pour le produit "${product.name}" doit être supérieur à zéro`,
          );
        }
        totalEnteredStock += enteredStock;

        let warehouse = warehouseCache.get(warehouseId);
        if (!warehouse) {
          const foundWarehouse = await this.warehouseRepository.findOne({
            where: { id: warehouseId },
          });
          if (!foundWarehouse) {
            throw new NotFoundException(
              `Entrepôt avec l'ID ${entry.warehouseId} introuvable`,
            );
          }
          warehouse = foundWarehouse;
          warehouseCache.set(warehouseId, warehouse);
        }

        const isLinked = (product.warehouseStocks ?? []).some(
          (stock) => Number(stock.warehouseId) === warehouseId,
        );
        if (!isLinked) {
          throw new BadRequestException(
            `Le produit "${product.name}" n'est pas associé au dépôt "${warehouse.name}"`,
          );
        }
      }

      if (totalEnteredStock <= 0) {
        throw new BadRequestException(
          `Le stock entré pour le produit "${product.name}" doit être supérieur à zéro`,
        );
      }
    }
  }

  /** Builds nested ImportItem entities (with their per-warehouse stocks). */
  private buildImportItems(items: ImportItemInput[]): ImportItem[] {
    return items.map((item) =>
      this.importItemRepository.create({
        product: { id: Number(item.productId) } as any,
        unitPrice: item.unitPrice,
        warehouseStocks: item.warehouseStocks.map((entry) => ({
          warehouse: { id: Number(entry.warehouseId) } as any,
          enteredStock: entry.enteredStock,
        })),
      }),
    );
  }

  /** Builds a grouped .xlsx workbook containing the imports and their product items. */
  async exportToExcel(confirmed?: boolean): Promise<Buffer> {
    const imports = await this.importRepository.find({
      where: confirmed === undefined ? {} : { confirmed },
      relations: [
        'supplier',
        'manufacturer',
        'account',
        'importItems',
        'importItems.product',
        'importItems.warehouseStocks',
        'importItems.warehouseStocks.warehouse',
      ],
      order: { createdAt: 'DESC' },
    });

    return buildGroupedExcelBuffer({
      sheetName: 'Entrées',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Date', key: 'date', width: 18, numFmt: 'dd/mm/yyyy' },
        { header: 'Statut', key: 'confirmed', width: 14 },
        { header: 'Fournisseur', key: 'supplier', width: 24 },
        { header: 'Fabricant', key: 'manufacturer', width: 24 },
        { header: 'Compte', key: 'account', width: 22 },
        { header: 'Observation', key: 'observation', width: 28 },
        { header: 'Nb produits', key: 'itemCount', width: 12 },
        { header: 'Produit', key: 'product', width: 32 },
        { header: 'Dépôt', key: 'warehouse', width: 22 },
        {
          header: 'Quantité entrée',
          key: 'enteredStock',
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
      groups: imports.map((imp) => ({
        row: {
          id: imp.id,
          date: imp.date ? new Date(imp.date) : '',
          confirmed: imp.confirmed ? 'Confirmée' : 'En attente',
          supplier: imp.supplier?.name ?? '',
          manufacturer: imp.manufacturer?.name ?? '',
          account: imp.account
            ? `${imp.account.firstname} ${imp.account.lastname}`
            : '',
          observation: imp.observation ?? '',
          itemCount: imp.importItems?.length ?? 0,
          product: '',
          warehouse: '',
          enteredStock: '',
          unitPrice: '',
          createdAt: imp.createdAt,
          updatedAt: imp.updatedAt,
        },
        children: (imp.importItems ?? []).flatMap((item) => {
          const stocks = item.warehouseStocks ?? [];
          const base = {
            id: '',
            date: '',
            confirmed: '',
            supplier: '',
            manufacturer: '',
            account: '',
            observation: '',
            itemCount: '',
            product: item.product?.name ?? '',
            createdAt: '',
            updatedAt: '',
          };

          if (stocks.length === 0) {
            return [
              {
                ...base,
                warehouse: '',
                enteredStock: 0,
                unitPrice: Number(item.unitPrice),
              },
            ];
          }

          return stocks.map((entry) => ({
            ...base,
            warehouse: entry.warehouse?.name ?? '',
            enteredStock: Number(entry.enteredStock),
            unitPrice: Number(item.unitPrice),
          }));
        }),
      })),
    });
  }

  async create(
    createImportDto: CreateImportDto,
    bonDeCommande?: string,
    bonDeLivraison?: string,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Import>> {
    if (createImportDto.importItems && createImportDto.importItems.length > 0) {
      await this.validateImportItems(createImportDto.importItems);
    }

    const importEntity = this.importRepository.create({
      date: createImportDto.date,
      observation: createImportDto.observation,
      confirmed: false,
      bonDeCommande: bonDeCommande ?? '',
      bonDeLivraison: bonDeLivraison ?? '',
      supplier: { id: createImportDto.supplierId } as any,
      manufacturer: { id: createImportDto.manufacturerId } as any,
      account: { id: createImportDto.accountId } as any,
      importItems: createImportDto.importItems
        ? this.buildImportItems(createImportDto.importItems)
        : undefined,
    });

    const savedImport = await this.importRepository.save(importEntity);

    await this.notificationsService
      .create(
        {
          message: `Nouvel import créé le ${new Date(savedImport.date).toLocaleDateString()}`,
          type: NotificationType.NEW_IMPORT,
        },
        actorAccountId,
      )
      .catch(() => {}); // Fire-and-forget — don't fail the import if notification fails

    const importWithRelations = (await this.importRepository.findOne({
      where: { id: savedImport.id },
      relations: IMPORT_RELATIONS,
    })) as Import;

    return successResponse(importWithRelations, 'Import créé avec succès');
  }

  async findAll(): Promise<SuccessResponse<Import[]>> {
    const imports = await this.importRepository.find({
      relations: IMPORT_RELATIONS,
      order: { createdAt: 'DESC' },
    });
    return successResponse(imports, 'Imports récupérés avec succès');
  }

  /**
   * Aggregated import counters used by the listing dashboard cards.
   * When `confirmed` is provided, only matching imports are counted.
   */
  async findStats(confirmed?: boolean): Promise<
    SuccessResponse<{
      totalImports: number;
      totalProducts: number;
      totalQuantity: number;
      totalValue: number;
    }>
  > {
    const baseItemQuery = () => {
      const query = this.importItemRepository
        .createQueryBuilder('item')
        .innerJoin('item.import', 'importRef');

      if (confirmed !== undefined) {
        query.where('importRef.confirmed = :confirmed', { confirmed });
      }

      return query;
    };

    const [totalImports, productRow, totalsRow] = await Promise.all([
      this.importRepository.count({
        where: confirmed === undefined ? {} : { confirmed },
      }),
      baseItemQuery()
        .innerJoin('item.product', 'product')
        .select('COUNT(DISTINCT product.id)', 'totalProducts')
        .getRawOne<{ totalProducts: string }>(),
      baseItemQuery()
        .innerJoin('item.warehouseStocks', 'stock')
        .select('COALESCE(SUM(stock.enteredStock), 0)', 'totalQuantity')
        .addSelect(
          'COALESCE(SUM(stock.enteredStock * item.unitPrice), 0)',
          'totalValue',
        )
        .getRawOne<{ totalQuantity: string; totalValue: string }>(),
    ]);

    return successResponse(
      {
        totalImports,
        totalProducts: Number(productRow?.totalProducts ?? 0),
        totalQuantity: Number(totalsRow?.totalQuantity ?? 0),
        totalValue:
          Math.round(Number(totalsRow?.totalValue ?? 0) * 100) / 100,
      },
      'Statistiques des entrées récupérées avec succès',
    );
  }

  async findFiltered(listImportDto: ListImportDto): Promise<
    SuccessResponse<{
      items: Import[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listImportDto.page ?? 1;
    let pageSize = listImportDto.pageSize ?? maxPageSize;

    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }

    const where: FindOptionsWhere<Import> = {};

    if (listImportDto.filters) {
      if (listImportDto.filters.observation) {
        where.observation = ILike(`%${listImportDto.filters.observation}%`);
      }

      if (listImportDto.filters.supplierId) {
        where.supplier = { id: listImportDto.filters.supplierId } as any;
      }

      if (listImportDto.filters.manufacturerId) {
        where.manufacturer = {
          id: listImportDto.filters.manufacturerId,
        } as any;
      }

      if (listImportDto.filters.accountId) {
        where.account = { id: listImportDto.filters.accountId } as any;
      }

      if (listImportDto.filters.confirmed !== undefined) {
        where.confirmed = listImportDto.filters.confirmed;
      }

      if (listImportDto.filters.dateFrom && listImportDto.filters.dateTo) {
        where.date = Between(
          new Date(listImportDto.filters.dateFrom),
          new Date(listImportDto.filters.dateTo),
        );
      } else if (listImportDto.filters.dateFrom) {
        where.date = Between(
          new Date(listImportDto.filters.dateFrom),
          new Date('9999-12-31'),
        );
      } else if (listImportDto.filters.dateTo) {
        where.date = Between(
          new Date('1970-01-01'),
          new Date(listImportDto.filters.dateTo),
        );
      }

      // --- Item-level filters: find matching import IDs separately ---
      const { productId, warehouseId } = listImportDto.filters;

      if (productId || warehouseId) {
        const itemQuery = this.importItemRepository
          .createQueryBuilder('item')
          .innerJoin('item.import', 'importRef')
          .select('importRef.id', 'importId')
          .distinct(true);

        if (productId) {
          itemQuery
            .innerJoin('item.product', 'filteredProduct')
            .andWhere('filteredProduct.id = :productId', { productId });
        }

        if (warehouseId) {
          itemQuery
            .innerJoin('item.warehouseStocks', 'warehouseStock')
            .andWhere('warehouseStock.warehouseId = :warehouseId', {
              warehouseId,
            });
        }

        const matchingRows = await itemQuery.getRawMany<{ importId: number }>();
        const matchingImportIds = [
          ...new Set(matchingRows.map((row) => Number(row.importId))),
        ];

        if (matchingImportIds.length === 0) {
          return successResponse(
            { items: [], total: 0, page, pageSize, lastPage: true },
            'Imports récupérés avec succès',
          );
        }

        (where as any).id = In(matchingImportIds);
      }
    }

    const [items, total] = await this.importRepository.findAndCount({
      where,
      relations: IMPORT_RELATIONS,
      skip: (page - 1) * pageSize,
      take: pageSize,
      order: { createdAt: 'DESC' },
    });

    const lastPage = page * pageSize >= total;

    return successResponse(
      { items, total, page, pageSize, lastPage },
      'Imports récupérés avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<Import>> {
    const importEntity = await this.importRepository.findOne({
      where: { id },
      relations: IMPORT_RELATIONS,
    });
    if (!importEntity) {
      throw new NotFoundException(`Import avec l'ID ${id} introuvable`);
    }
    return successResponse(importEntity, 'Import récupéré avec succès');
  }

  async update(
    id: number,
    updateImportDto: UpdateImportDto,
    bonDeCommande?: string,
    bonDeLivraison?: string,
  ): Promise<SuccessResponse<Import>> {
    const importEntity = await this.findOne(id);

    // Prevent updating a confirmed import
    if (importEntity.data.confirmed) {
      throw new ConflictException(
        'Impossible de modifier un import déjà confirmé',
      );
    }

    // Update file fields if new files were uploaded
    if (bonDeCommande !== undefined) {
      importEntity.data.bonDeCommande = bonDeCommande;
    }
    if (bonDeLivraison !== undefined) {
      importEntity.data.bonDeLivraison = bonDeLivraison;
    }

    // Update scalar fields
    if (updateImportDto.date !== undefined) {
      importEntity.data.date = new Date(updateImportDto.date);
    }
    if (updateImportDto.observation !== undefined) {
      importEntity.data.observation = updateImportDto.observation;
    }
    if (updateImportDto.supplierId !== undefined) {
      importEntity.data.supplier = { id: updateImportDto.supplierId } as any;
    }
    if (updateImportDto.manufacturerId !== undefined) {
      importEntity.data.manufacturer = {
        id: updateImportDto.manufacturerId,
      } as any;
    }
    if (updateImportDto.accountId !== undefined) {
      importEntity.data.account = { id: updateImportDto.accountId } as any;
    }

    // Handle import items update: remove old, add new
    if (updateImportDto.importItems !== undefined) {
      await this.validateImportItems(updateImportDto.importItems);

      // Remove old items (their per-warehouse rows are removed by cascade)
      if (importEntity.data.importItems?.length > 0) {
        await this.importItemRepository.remove(importEntity.data.importItems);
      }

      // Set new items
      importEntity.data.importItems = this.buildImportItems(
        updateImportDto.importItems,
      );
    }

    await this.importRepository.save(importEntity.data);

    // Reload so the response includes the freshly saved per-warehouse rows.
    const updatedImport = await this.findOne(id);
    return successResponse(updatedImport.data, 'Import mis à jour avec succès');
  }

  async confirm(
    id: number,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Import>> {
    const importEntity = await this.findOne(id);

    if (importEntity.data.confirmed) {
      throw new ConflictException('Cet import est déjà confirmé');
    }

    if (
      !importEntity.data.importItems ||
      importEntity.data.importItems.length === 0
    ) {
      throw new BadRequestException(
        'Impossible de confirmer un import sans articles',
      );
    }

    // Update product stock and average price for each item
    for (const item of importEntity.data.importItems) {
      const product = await this.productRepository.findOne({
        where: { id: item.product.id },
        relations: ['warehouseStocks', 'suppliers'],
      });

      if (!product) {
        throw new NotFoundException(
          `Produit avec l'ID ${item.product.id} introuvable lors de la confirmation`,
        );
      }

      const oldStock = Number(product.stock);
      const oldAvgPrice = Number(product.averagePrice);
      const unitPrice = Number(item.unitPrice);
      const stocks = product.warehouseStocks ?? [];
      let enteredStock = 0;
      let legacyEnteredStock = 0;

      // Distribute the entered quantities across the product's warehouse
      // associations, recreating missing associations if they were removed
      // after the import was created.
      for (const entry of item.warehouseStocks ?? []) {
        const amount = Number(entry.enteredStock);
        if (!Number.isFinite(amount) || amount <= 0) continue;

        enteredStock += amount;
        const targetWarehouseId = entry.warehouse?.id ?? entry.warehouseId;

        if (targetWarehouseId === null || targetWarehouseId === undefined) {
          // Legacy row whose warehouse was deleted: fall back to the
          // product's first warehouse association.
          legacyEnteredStock += amount;
          continue;
        }

        let target = stocks.find(
          (stock) =>
            Number(stock.warehouseId) === Number(targetWarehouseId),
        );
        if (!target) {
          target = this.productWarehouseRepository.create({
            productId: product.id,
            warehouseId: Number(targetWarehouseId),
            stock: 0,
          });
          stocks.push(target);
        }
        target.stock = Number(target.stock) + amount;
      }

      product.warehouseStocks = stocks;

      if (legacyEnteredStock > 0) {
        addProductStock(product, legacyEnteredStock);
      }

      if (stocks.length > 0) {
        product.stock = stocks.reduce(
          (total, stock) => total + Number(stock.stock),
          0,
        );
      } else {
        product.stock = oldStock + enteredStock;
      }

      // Calculate new average price across every entered depot quantity
      const newStock = oldStock + enteredStock;
      const newAvgPrice =
        newStock > 0
          ? (oldStock * oldAvgPrice + enteredStock * unitPrice) / newStock
          : unitPrice;
      product.averagePrice = Math.round(newAvgPrice * 100) / 100; // Round to 2 decimals

      const supplier = importEntity.data.supplier;
      if (supplier) {
        const alreadyAssociated = product.suppliers?.some(
          (s) => s.id === supplier.id,
        );
        if (!alreadyAssociated) {
          if (!product.suppliers) {
            product.suppliers = [];
          }
          product.suppliers.push(supplier);
        }
      }

      await this.productRepository.save(product);
    }

    // Mark import as confirmed
    importEntity.data.confirmed = true;
    await this.importRepository.save(importEntity.data);

    this.notificationsService
      .create(
        {
          message: `Import confirmé le ${new Date(importEntity.data.date).toLocaleDateString()}`,
          type: NotificationType.IMPORT_CONFIRMED,
        },
        actorAccountId,
      )
      .catch(() => {}); // Fire-and-forget — don't fail the confirmation if notification fails

    // Reload so the response exposes the updated product stock/average price
    // and per-warehouse stock associations to the frontend.
    const confirmedImport = (await this.importRepository.findOne({
      where: { id },
      relations: [
        ...IMPORT_RELATIONS,
        'importItems.product.warehouseStocks',
        'importItems.product.warehouseStocks.warehouse',
      ],
    })) as Import;

    return successResponse(confirmedImport, 'Import confirmé avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const importEntity = await this.findOne(id);

    await this.importRepository.remove(importEntity.data);
    return successResponse(null, 'Import supprimé avec succès');
  }
}
