import { Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import { Import } from '../../../import-export-module/entities/import.entity';
import { Export } from '../../../import-export-module/entities/export.entity';
import { ProductRequest } from '../../../request-return-module/entities/request.entity';
import { Return } from '../../../request-return-module/entities/return.entity';
import { PurchaseRequest } from '../../../purchase-request-module/entities/purchase-request.entity';
import { Product } from '../../../product-module/entities/product.entity';
import {
  getProductStockStatus,
  round2,
  toBoolean,
  toDateOnly,
  toIsoDateTime,
  toNumber,
} from '../tools/ai-helpers';
import { AgentToolError } from '../tools/ai-tool.types';
import { DocumentsQueryService } from '../documents/documents-query.service';
import type {
  ListRecordsInput,
  ListRecordsResult,
  RecordEntity,
} from './query.types';

function assertDateRange(dateFrom?: string, dateTo?: string): void {
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new AgentToolError(
      'INVALID_INPUT',
      'dateFrom must be earlier than or equal to dateTo.',
    );
  }
}

function nullableId(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapNestedProduct(product: Product | null | undefined) {
  if (!product) return null;
  const stock = toNumber(product.stock);
  const minimumStock = toNumber(product.minimumStock);
  const averagePrice = toNumber(product.averagePrice);
  return {
    id: product.id,
    name: product.name,
    unit: product.unit?.name ?? null,
    stock: round2(stock),
    minimumStock: round2(minimumStock),
    stockStatus: getProductStockStatus(stock, minimumStock),
    averagePrice: round2(averagePrice),
    stockValue: round2(stock * averagePrice),
  };
}

function mapNestedSite(
  site:
    | {
        id: number;
        name: string;
        address?: string | null;
        status?: string | null;
      }
    | null
    | undefined,
) {
  if (!site) return null;
  return {
    id: site.id,
    name: site.name,
    address: site.address ?? null,
    status: site.status ?? null,
  };
}

/**
 * Read-only queries for business documents: imports, exports, product
 * requests, returns and purchase requests. Account relations are never
 * projected (no creator, no account names/ids). Attached/generated document
 * metadata is included on detail responses.
 */
@Injectable()
export class OperationsQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly documents: DocumentsQueryService,
  ) {}

  async list(input: ListRecordsInput): Promise<ListRecordsResult> {
    switch (input.entity) {
      case 'imports':
        return this.listImports(input);
      case 'exports':
        return this.listExports(input);
      case 'product_requests':
        return this.listProductRequests(input);
      case 'returns':
        return this.listReturns(input);
      case 'purchase_requests':
        return this.listPurchaseRequests(input);
      default:
        throw new AgentToolError(
          'INVALID_INPUT',
          `Entity "${input.entity}" is not handled by operations queries.`,
        );
    }
  }

  async get(entity: RecordEntity, id: number): Promise<unknown> {
    switch (entity) {
      case 'imports':
        return this.getImport(id);
      case 'exports':
        return this.getExport(id);
      case 'product_requests':
        return this.getProductRequest(id);
      case 'returns':
        return this.getReturn(id);
      case 'purchase_requests':
        return this.getPurchaseRequest(id);
      default:
        throw new AgentToolError(
          'INVALID_INPUT',
          `Entity "${entity}" is not handled by operations queries.`,
        );
    }
  }

  private result(
    entity: RecordEntity,
    total: number,
    items: unknown[],
    input: ListRecordsInput,
    extra?: { note?: string },
  ): ListRecordsResult {
    return {
      entity,
      total,
      returned: items.length,
      hasMore: input.offset + items.length < total,
      limit: input.limit,
      offset: input.offset,
      ...(extra?.note ? { note: extra.note } : {}),
      items,
    };
  }

  private async countDistinct(
    qb: SelectQueryBuilder<any>,
    alias: string,
  ): Promise<number> {
    const row = await qb
      .clone()
      .select(`COUNT(DISTINCT ${alias}.id)`, 'total')
      .getRawOne();
    return toNumber(row?.total);
  }

  private pageLimitOffset(input: ListRecordsInput) {
    return { limit: input.limit, offset: input.offset };
  }

  private async documentsFor(
    entity: 'imports' | 'exports' | 'product_requests' | 'returns' | 'purchase_requests',
    recordId: number,
  ) {
    const result = await this.documents.listDocuments({ entity, recordId });
    return result.items;
  }

  // ---------------------------------------------------------------------------
  // Imports
  // ---------------------------------------------------------------------------

  private async listImports(input: ListRecordsInput): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const base = this.dataSource
      .getRepository(Import)
      .createQueryBuilder('imp')
      .leftJoin('imp.supplier', 'supplier')
      .leftJoin('imp.manufacturer', 'manufacturer');

    if (input.search) {
      base.andWhere(
        `(LOWER(COALESCE(imp.observation, '')) LIKE :search
          OR LOWER(COALESCE(imp.bonDeCommande, '')) LIKE :search
          OR LOWER(COALESCE(imp.bonDeLivraison, '')) LIKE :search
          OR LOWER(COALESCE(supplier.name, '')) LIKE :search
          OR LOWER(COALESCE(manufacturer.name, '')) LIKE :search
          OR EXISTS (
            SELECT 1 FROM import_items fii
            JOIN products fp ON fp.id = fii.productId
            WHERE fii.importId = imp.id AND LOWER(fp.name) LIKE :search
          ))`,
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.confirmed !== undefined) {
      base.andWhere('imp.confirmed = :confirmed', {
        confirmed: input.confirmed,
      });
    }
    if (input.dateFrom) {
      base.andWhere('imp.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      base.andWhere('imp.date <= :dateTo', { dateTo: input.dateTo });
    }
    if (input.supplierId) {
      base.andWhere('supplier.id = :supplierId', {
        supplierId: input.supplierId,
      });
    }
    if (input.manufacturerId) {
      base.andWhere('manufacturer.id = :manufacturerId', {
        manufacturerId: input.manufacturerId,
      });
    }
    if (input.productId) {
      base.andWhere(
        'EXISTS (SELECT 1 FROM import_items fii WHERE fii.importId = imp.id AND fii.productId = :productId)',
        { productId: input.productId },
      );
    }
    if (input.warehouseId) {
      base.andWhere(
        `EXISTS (
          SELECT 1 FROM import_items fii
          JOIN import_item_warehouses fws ON fws.importItemId = fii.id
          WHERE fii.importId = imp.id AND fws.warehouseId = :warehouseId
        )`,
        { warehouseId: input.warehouseId },
      );
    }

    const total = await this.countDistinct(base, 'imp');
    const rows = await base
      .clone()
      .select('imp.id', 'id')
      .addSelect('imp.date', 'date')
      .addSelect('imp.observation', 'observation')
      .addSelect('imp.confirmed', 'confirmed')
      .addSelect('imp.bonDeCommande', 'bonDeCommande')
      .addSelect('imp.bonDeLivraison', 'bonDeLivraison')
      .addSelect('imp.createdAt', 'createdAt')
      .addSelect('imp.updatedAt', 'updatedAt')
      .addSelect('supplier.id', 'supplierId')
      .addSelect('supplier.name', 'supplierName')
      .addSelect('supplier.contact', 'supplierContact')
      .addSelect('manufacturer.id', 'manufacturerId')
      .addSelect('manufacturer.name', 'manufacturerName')
      .addSelect('manufacturer.contact', 'manufacturerContact')
      .addSelect(
        '(SELECT COUNT(*) FROM import_items fii WHERE fii.importId = imp.id)',
        'itemCount',
      )
      .addSelect(
        `(SELECT COALESCE(SUM(fws.enteredStock), 0)
          FROM import_items fii
          JOIN import_item_warehouses fws ON fws.importItemId = fii.id
          WHERE fii.importId = imp.id)`,
        'totalQuantity',
      )
      .addSelect(
        `(SELECT COALESCE(SUM(fws.enteredStock * fii.unitPrice), 0)
          FROM import_items fii
          JOIN import_item_warehouses fws ON fws.importItemId = fii.id
          WHERE fii.importId = imp.id)`,
        'totalValue',
      )
      .orderBy('imp.date', 'DESC')
      .addOrderBy('imp.id', 'DESC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      date: toDateOnly(row.date),
      observation: row.observation ?? null,
      confirmed: toBoolean(row.confirmed),
      bonDeCommande: row.bonDeCommande ?? null,
      bonDeLivraison: row.bonDeLivraison ?? null,
      supplier:
        nullableId(row.supplierId) === null
          ? null
          : {
              id: toNumber(row.supplierId),
              name: row.supplierName,
              contact: row.supplierContact ?? null,
            },
      manufacturer:
        nullableId(row.manufacturerId) === null
          ? null
          : {
              id: toNumber(row.manufacturerId),
              name: row.manufacturerName,
              contact: row.manufacturerContact ?? null,
            },
      itemCount: toNumber(row.itemCount),
      totalQuantity: round2(toNumber(row.totalQuantity)),
      totalValue: round2(toNumber(row.totalValue)),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('imports', total, items, input, {
      note: 'totalQuantity is the sum of enteredStock across all warehouse splits; totalValue = sum(enteredStock * unitPrice). Use get_record with entity "imports" for items and warehouse breakdowns.',
    });
  }

  private async getImport(id: number) {
    const record = await this.dataSource.getRepository(Import).findOne({
      where: { id },
      loadEagerRelations: false,
      relations: [
        'importItems',
        'importItems.product',
        'importItems.product.unit',
        'importItems.warehouseStocks',
        'importItems.warehouseStocks.warehouse',
        'supplier',
        'manufacturer',
      ],
    });
    if (!record) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Import with id ${id} was not found.`,
        'Use list_records with entity "imports" to find valid import ids.',
      );
    }

    const items = [...(record.importItems ?? [])]
      .sort((a, b) => a.id - b.id)
      .map((item) => {
        const unitPrice = toNumber(item.unitPrice);
        const warehouseStocks = [...(item.warehouseStocks ?? [])]
          .sort((a, b) =>
            (a.warehouse?.name ?? '').localeCompare(b.warehouse?.name ?? ''),
          )
          .map((ws) => {
            const enteredStock = toNumber(ws.enteredStock);
            return {
              id: ws.id,
              warehouseId: ws.warehouseId ?? ws.warehouse?.id ?? null,
              warehouseName: ws.warehouse?.name ?? null,
              warehouseAddress: ws.warehouse?.address ?? null,
              enteredStock: round2(enteredStock),
            };
          });
        const quantity = warehouseStocks.reduce(
          (sum, ws) => sum + ws.enteredStock,
          0,
        );
        return {
          id: item.id,
          product: mapNestedProduct(item.product),
          unitPrice: round2(unitPrice),
          quantity: round2(quantity),
          value: round2(quantity * unitPrice),
          warehouseStocks,
          createdAt: toIsoDateTime(item.createdAt),
          updatedAt: toIsoDateTime(item.updatedAt),
        };
      });

    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    const totalValue = items.reduce((sum, item) => sum + item.value, 0);
    const documents = await this.documentsFor('imports', id);

    return {
      id: record.id,
      date: toDateOnly(record.date),
      observation: record.observation ?? null,
      confirmed: toBoolean(record.confirmed),
      bonDeCommande: record.bonDeCommande ?? null,
      bonDeLivraison: record.bonDeLivraison ?? null,
      supplier: record.supplier
        ? {
            id: record.supplier.id,
            name: record.supplier.name,
            contact: record.supplier.contact ?? null,
            address: record.supplier.address ?? null,
          }
        : null,
      manufacturer: record.manufacturer
        ? {
            id: record.manufacturer.id,
            name: record.manufacturer.name,
            contact: record.manufacturer.contact ?? null,
            address: record.manufacturer.address ?? null,
          }
        : null,
      items,
      itemCount: items.length,
      totalQuantity: round2(totalQuantity),
      totalValue: round2(totalValue),
      documents,
      createdAt: toIsoDateTime(record.createdAt),
      updatedAt: toIsoDateTime(record.updatedAt),
    };
  }

  // ---------------------------------------------------------------------------
  // Exports
  // ---------------------------------------------------------------------------

  private async listExports(input: ListRecordsInput): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const base = this.dataSource
      .getRepository(Export)
      .createQueryBuilder('exp')
      .leftJoin('exp.fromWarehouse', 'fromWarehouse')
      .leftJoin('exp.warehouse', 'warehouse')
      .leftJoin('exp.constructionSite', 'constructionSite');

    if (input.search) {
      base.andWhere(
        `(LOWER(COALESCE(exp.observation, '')) LIKE :search
          OR LOWER(COALESCE(exp.shippingMethod, '')) LIKE :search
          OR LOWER(COALESCE(exp.constructionSiteName, '')) LIKE :search
          OR LOWER(COALESCE(constructionSite.name, '')) LIKE :search
          OR LOWER(COALESCE(exp.entrepriseName, '')) LIKE :search
          OR LOWER(COALESCE(exp.clientName, '')) LIKE :search
          OR LOWER(COALESCE(exp.address, '')) LIKE :search
          OR LOWER(COALESCE(exp.matriculeFiscale, '')) LIKE :search
          OR LOWER(COALESCE(exp.transporterName, '')) LIKE :search
          OR LOWER(COALESCE(exp.transporterMatricule, '')) LIKE :search
          OR EXISTS (
            SELECT 1 FROM export_items fei
            JOIN products fp ON fp.id = fei.productId
            WHERE fei.exportId = exp.id AND LOWER(fp.name) LIKE :search
          ))`,
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.confirmed !== undefined) {
      base.andWhere('exp.confirmed = :confirmed', {
        confirmed: input.confirmed,
      });
    }
    if (input.exportType) {
      base.andWhere('exp.exportType = :exportType', {
        exportType: input.exportType,
      });
    }
    if (input.dateFrom) {
      base.andWhere('exp.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      base.andWhere('exp.date <= :dateTo', { dateTo: input.dateTo });
    }
    if (input.productId) {
      base.andWhere(
        'EXISTS (SELECT 1 FROM export_items fei WHERE fei.exportId = exp.id AND fei.productId = :productId)',
        { productId: input.productId },
      );
    }
    if (input.warehouseId) {
      base.andWhere(
        `(fromWarehouse.id = :warehouseId
          OR warehouse.id = :warehouseId
          OR EXISTS (
            SELECT 1 FROM export_items fei
            JOIN export_item_warehouses few ON few.exportItemId = fei.id
            WHERE fei.exportId = exp.id AND few.warehouseId = :warehouseId
          ))`,
        { warehouseId: input.warehouseId },
      );
    }
    if (input.constructionSiteId) {
      base.andWhere('constructionSite.id = :siteId', {
        siteId: input.constructionSiteId,
      });
    }

    const total = await this.countDistinct(base, 'exp');
    const rows = await base
      .clone()
      .select('exp.id', 'id')
      .addSelect('exp.date', 'date')
      .addSelect('exp.observation', 'observation')
      .addSelect('exp.shippingMethod', 'shippingMethod')
      .addSelect('exp.confirmed', 'confirmed')
      .addSelect('exp.exportType', 'exportType')
      .addSelect('exp.constructionSiteName', 'constructionSiteName')
      .addSelect('exp.entrepriseName', 'entrepriseName')
      .addSelect('exp.address', 'address')
      .addSelect('exp.matriculeFiscale', 'matriculeFiscale')
      .addSelect('exp.clientName', 'clientName')
      .addSelect('exp.withTransporter', 'withTransporter')
      .addSelect('exp.transporterName', 'transporterName')
      .addSelect('exp.transporterMatricule', 'transporterMatricule')
      .addSelect('exp.ficheExpedition', 'ficheExpedition')
      .addSelect('exp.createdAt', 'createdAt')
      .addSelect('exp.updatedAt', 'updatedAt')
      .addSelect('fromWarehouse.id', 'fromWarehouseId')
      .addSelect('fromWarehouse.name', 'fromWarehouseName')
      .addSelect('warehouse.id', 'warehouseId')
      .addSelect('warehouse.name', 'warehouseName')
      .addSelect('constructionSite.id', 'constructionSiteId')
      .addSelect('constructionSite.name', 'constructionSiteNameJoined')
      .addSelect('constructionSite.status', 'constructionSiteStatus')
      .addSelect(
        '(SELECT COUNT(*) FROM export_items fei WHERE fei.exportId = exp.id)',
        'itemCount',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fei.exitedStock), 0) FROM export_items fei WHERE fei.exportId = exp.id)',
        'totalQuantity',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fei.exitedStock * fei.unitPrice), 0) FROM export_items fei WHERE fei.exportId = exp.id)',
        'totalValue',
      )
      .orderBy('exp.date', 'DESC')
      .addOrderBy('exp.id', 'DESC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      date: toDateOnly(row.date),
      observation: row.observation ?? null,
      shippingMethod: row.shippingMethod ?? null,
      confirmed: toBoolean(row.confirmed),
      exportType: row.exportType,
      fromWarehouse:
        nullableId(row.fromWarehouseId) === null
          ? null
          : {
              id: toNumber(row.fromWarehouseId),
              name: row.fromWarehouseName,
            },
      warehouse:
        nullableId(row.warehouseId) === null
          ? null
          : { id: toNumber(row.warehouseId), name: row.warehouseName },
      constructionSite:
        nullableId(row.constructionSiteId) === null
          ? null
          : {
              id: toNumber(row.constructionSiteId),
              name: row.constructionSiteNameJoined,
              status: row.constructionSiteStatus ?? null,
            },
      constructionSiteName: row.constructionSiteName ?? null,
      entrepriseName: row.entrepriseName ?? null,
      address: row.address ?? null,
      matriculeFiscale: row.matriculeFiscale ?? null,
      clientName: row.clientName ?? null,
      withTransporter: toBoolean(row.withTransporter),
      transporterName: row.transporterName ?? null,
      transporterMatricule: row.transporterMatricule ?? null,
      ficheExpedition: row.ficheExpedition ?? null,
      itemCount: toNumber(row.itemCount),
      totalQuantity: round2(toNumber(row.totalQuantity)),
      totalValue: round2(toNumber(row.totalValue)),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('exports', total, items, input, {
      note: 'totalQuantity is the sum of exitedStock per item; totalValue = sum(exitedStock * unitPrice). exportType is one of to-warehouse, to-construction-site, external.',
    });
  }

  private async getExport(id: number) {
    const record = await this.dataSource.getRepository(Export).findOne({
      where: { id },
      loadEagerRelations: false,
      relations: [
        'exportItems',
        'exportItems.product',
        'exportItems.product.unit',
        'exportItems.warehouseStocks',
        'exportItems.warehouseStocks.warehouse',
        'fromWarehouse',
        'warehouse',
        'constructionSite',
      ],
    });
    if (!record) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Export with id ${id} was not found.`,
        'Use list_records with entity "exports" to find valid export ids.',
      );
    }

    const items = [...(record.exportItems ?? [])]
      .sort((a, b) => a.id - b.id)
      .map((item) => {
        const exitedStock = toNumber(item.exitedStock);
        const unitPrice = toNumber(item.unitPrice);
        const warehouseStocks = [...(item.warehouseStocks ?? [])]
          .sort((a, b) =>
            (a.warehouse?.name ?? '').localeCompare(b.warehouse?.name ?? ''),
          )
          .map((ws) => ({
            id: ws.id,
            warehouseId: ws.warehouseId ?? ws.warehouse?.id ?? null,
            warehouseName: ws.warehouse?.name ?? null,
            warehouseAddress: ws.warehouse?.address ?? null,
            exitedStock: round2(toNumber(ws.exitedStock)),
          }));
        return {
          id: item.id,
          product: mapNestedProduct(item.product),
          exitedStock: round2(exitedStock),
          unitPrice: round2(unitPrice),
          value: round2(exitedStock * unitPrice),
          warehouseStocks,
          createdAt: toIsoDateTime(item.createdAt),
          updatedAt: toIsoDateTime(item.updatedAt),
        };
      });

    const totalQuantity = items.reduce((sum, item) => sum + item.exitedStock, 0);
    const totalValue = items.reduce((sum, item) => sum + item.value, 0);
    const documents = await this.documentsFor('exports', id);

    return {
      id: record.id,
      date: toDateOnly(record.date),
      observation: record.observation ?? null,
      shippingMethod: record.shippingMethod ?? null,
      confirmed: toBoolean(record.confirmed),
      exportType: record.exportType,
      fromWarehouse: record.fromWarehouse
        ? {
            id: record.fromWarehouse.id,
            name: record.fromWarehouse.name,
            address: record.fromWarehouse.address ?? null,
          }
        : null,
      warehouse: record.warehouse
        ? {
            id: record.warehouse.id,
            name: record.warehouse.name,
            address: record.warehouse.address ?? null,
          }
        : null,
      constructionSite: mapNestedSite(record.constructionSite),
      constructionSiteName: record.constructionSiteName ?? null,
      entrepriseName: record.entrepriseName ?? null,
      address: record.address ?? null,
      matriculeFiscale: record.matriculeFiscale ?? null,
      clientName: record.clientName ?? null,
      withTransporter: toBoolean(record.withTransporter),
      transporterName: record.transporterName ?? null,
      transporterMatricule: record.transporterMatricule ?? null,
      ficheExpedition: record.ficheExpedition ?? null,
      items,
      itemCount: items.length,
      totalQuantity: round2(totalQuantity),
      totalValue: round2(totalValue),
      documents,
      createdAt: toIsoDateTime(record.createdAt),
      updatedAt: toIsoDateTime(record.updatedAt),
    };
  }

  // ---------------------------------------------------------------------------
  // Product requests
  // ---------------------------------------------------------------------------

  private async listProductRequests(
    input: ListRecordsInput,
  ): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const base = this.dataSource
      .getRepository(ProductRequest)
      .createQueryBuilder('req')
      .leftJoin('req.constructionSite', 'site');

    if (input.search) {
      base.andWhere(
        `(LOWER(COALESCE(req.observation, '')) LIKE :search
          OR LOWER(COALESCE(req.constructionSiteName, '')) LIKE :search
          OR LOWER(COALESCE(site.name, '')) LIKE :search
          OR EXISTS (
            SELECT 1 FROM request_items fri
            JOIN products fp ON fp.id = fri.productId
            WHERE fri.exportId = req.id AND LOWER(fp.name) LIKE :search
          ))`,
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.confirmed !== undefined) {
      base.andWhere('req.confirmed = :confirmed', {
        confirmed: input.confirmed,
      });
    }
    if (input.dateFrom) {
      base.andWhere('req.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      base.andWhere('req.date <= :dateTo', { dateTo: input.dateTo });
    }
    if (input.productId) {
      base.andWhere(
        'EXISTS (SELECT 1 FROM request_items fri WHERE fri.exportId = req.id AND fri.productId = :productId)',
        { productId: input.productId },
      );
    }
    if (input.constructionSiteId) {
      base.andWhere('site.id = :siteId', { siteId: input.constructionSiteId });
    }

    const total = await this.countDistinct(base, 'req');
    const rows = await base
      .clone()
      .select('req.id', 'id')
      .addSelect('req.date', 'date')
      .addSelect('req.observation', 'observation')
      .addSelect('req.confirmed', 'confirmed')
      .addSelect('req.constructionSiteName', 'constructionSiteName')
      .addSelect('req.ficheExpedition', 'ficheExpedition')
      .addSelect('req.createdAt', 'createdAt')
      .addSelect('req.updatedAt', 'updatedAt')
      .addSelect('site.id', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('site.address', 'siteAddress')
      .addSelect('site.status', 'siteStatus')
      .addSelect(
        '(SELECT COUNT(*) FROM request_items fri WHERE fri.exportId = req.id)',
        'itemCount',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fri.requestedStock), 0) FROM request_items fri WHERE fri.exportId = req.id)',
        'totalRequestedQuantity',
      )
      .orderBy('req.date', 'DESC')
      .addOrderBy('req.id', 'DESC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      date: toDateOnly(row.date),
      observation: row.observation ?? null,
      confirmed: toBoolean(row.confirmed),
      constructionSite:
        nullableId(row.siteId) === null
          ? null
          : {
              id: toNumber(row.siteId),
              name: row.siteName,
              address: row.siteAddress ?? null,
              status: row.siteStatus ?? null,
            },
      constructionSiteName: row.constructionSiteName ?? null,
      ficheExpedition: row.ficheExpedition ?? null,
      itemCount: toNumber(row.itemCount),
      totalRequestedQuantity: round2(toNumber(row.totalRequestedQuantity)),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('product_requests', total, items, input);
  }

  private async getProductRequest(id: number) {
    const record = await this.dataSource
      .getRepository(ProductRequest)
      .findOne({
        where: { id },
        loadEagerRelations: false,
        relations: [
          'requestItems',
          'requestItems.product',
          'requestItems.product.unit',
          'constructionSite',
        ],
      });
    if (!record) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Product request with id ${id} was not found.`,
        'Use list_records with entity "product_requests" to find valid request ids.',
      );
    }

    const items = [...(record.requestItems ?? [])]
      .sort((a, b) => a.id - b.id)
      .map((item) => {
        const requestedStock = toNumber(item.requestedStock);
        const productStock = toNumber(item.product?.stock);
        return {
          id: item.id,
          product: mapNestedProduct(item.product),
          requestedStock: round2(requestedStock),
          requestedVsCurrentStock: {
            currentProductStock: round2(productStock),
            requestedExceedsCurrentStock: requestedStock > productStock,
          },
          createdAt: toIsoDateTime(item.createdAt),
          updatedAt: toIsoDateTime(item.updatedAt),
        };
      });

    const totalRequestedQuantity = items.reduce(
      (sum, item) => sum + item.requestedStock,
      0,
    );
    const documents = await this.documentsFor('product_requests', id);

    return {
      id: record.id,
      date: toDateOnly(record.date),
      observation: record.observation ?? null,
      confirmed: toBoolean(record.confirmed),
      constructionSite: mapNestedSite(record.constructionSite),
      constructionSiteName: record.constructionSiteName ?? null,
      ficheExpedition: record.ficheExpedition ?? null,
      items,
      itemCount: items.length,
      totalRequestedQuantity: round2(totalRequestedQuantity),
      documents,
      createdAt: toIsoDateTime(record.createdAt),
      updatedAt: toIsoDateTime(record.updatedAt),
    };
  }

  // ---------------------------------------------------------------------------
  // Returns
  // ---------------------------------------------------------------------------

  private async listReturns(input: ListRecordsInput): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const base = this.dataSource
      .getRepository(Return)
      .createQueryBuilder('ret')
      .leftJoin('ret.constructionSite', 'site');

    if (input.search) {
      base.andWhere(
        `(LOWER(COALESCE(ret.observation, '')) LIKE :search
          OR LOWER(COALESCE(ret.constructionSiteName, '')) LIKE :search
          OR LOWER(COALESCE(site.name, '')) LIKE :search
          OR LOWER(COALESCE(ret.transporterName, '')) LIKE :search
          OR LOWER(COALESCE(ret.transporterMatricule, '')) LIKE :search
          OR EXISTS (
            SELECT 1 FROM return_items fri
            JOIN products fp ON fp.id = fri.productId
            WHERE fri.returnId = ret.id AND LOWER(fp.name) LIKE :search
          ))`,
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.confirmed !== undefined) {
      base.andWhere('ret.confirmed = :confirmed', {
        confirmed: input.confirmed,
      });
    }
    if (input.dateFrom) {
      base.andWhere('ret.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      base.andWhere('ret.date <= :dateTo', { dateTo: input.dateTo });
    }
    if (input.productId) {
      base.andWhere(
        'EXISTS (SELECT 1 FROM return_items fri WHERE fri.returnId = ret.id AND fri.productId = :productId)',
        { productId: input.productId },
      );
    }
    if (input.constructionSiteId) {
      base.andWhere('site.id = :siteId', { siteId: input.constructionSiteId });
    }

    const total = await this.countDistinct(base, 'ret');
    const rows = await base
      .clone()
      .select('ret.id', 'id')
      .addSelect('ret.date', 'date')
      .addSelect('ret.observation', 'observation')
      .addSelect('ret.confirmed', 'confirmed')
      .addSelect('ret.constructionSiteName', 'constructionSiteName')
      .addSelect('ret.transporterName', 'transporterName')
      .addSelect('ret.transporterMatricule', 'transporterMatricule')
      .addSelect('ret.bonRetour', 'bonRetour')
      .addSelect('ret.createdAt', 'createdAt')
      .addSelect('ret.updatedAt', 'updatedAt')
      .addSelect('site.id', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('site.address', 'siteAddress')
      .addSelect('site.status', 'siteStatus')
      .addSelect(
        '(SELECT COUNT(*) FROM return_items fri WHERE fri.returnId = ret.id)',
        'itemCount',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fri.returnedStock), 0) FROM return_items fri WHERE fri.returnId = ret.id)',
        'totalReturnedQuantity',
      )
      .orderBy('ret.date', 'DESC')
      .addOrderBy('ret.id', 'DESC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      date: toDateOnly(row.date),
      observation: row.observation ?? null,
      confirmed: toBoolean(row.confirmed),
      constructionSite:
        nullableId(row.siteId) === null
          ? null
          : {
              id: toNumber(row.siteId),
              name: row.siteName,
              address: row.siteAddress ?? null,
              status: row.siteStatus ?? null,
            },
      constructionSiteName: row.constructionSiteName ?? null,
      transporterName: row.transporterName ?? null,
      transporterMatricule: row.transporterMatricule ?? null,
      bonRetour: row.bonRetour ?? null,
      itemCount: toNumber(row.itemCount),
      totalReturnedQuantity: round2(toNumber(row.totalReturnedQuantity)),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('returns', total, items, input);
  }

  private async getReturn(id: number) {
    const record = await this.dataSource.getRepository(Return).findOne({
      where: { id },
      loadEagerRelations: false,
      relations: [
        'returnItems',
        'returnItems.product',
        'returnItems.product.unit',
        'constructionSite',
      ],
    });
    if (!record) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Return with id ${id} was not found.`,
        'Use list_records with entity "returns" to find valid return ids.',
      );
    }

    const items = [...(record.returnItems ?? [])]
      .sort((a, b) => a.id - b.id)
      .map((item) => ({
        id: item.id,
        product: mapNestedProduct(item.product),
        returnedStock: round2(toNumber(item.returnedStock)),
        reason: item.reason ?? null,
        createdAt: toIsoDateTime(item.createdAt),
        updatedAt: toIsoDateTime(item.updatedAt),
      }));

    const totalReturnedQuantity = items.reduce(
      (sum, item) => sum + item.returnedStock,
      0,
    );
    const documents = await this.documentsFor('returns', id);

    return {
      id: record.id,
      date: toDateOnly(record.date),
      observation: record.observation ?? null,
      confirmed: toBoolean(record.confirmed),
      constructionSite: mapNestedSite(record.constructionSite),
      constructionSiteName: record.constructionSiteName ?? null,
      transporterName: record.transporterName ?? null,
      transporterMatricule: record.transporterMatricule ?? null,
      bonRetour: record.bonRetour ?? null,
      items,
      itemCount: items.length,
      totalReturnedQuantity: round2(totalReturnedQuantity),
      documents,
      note: 'The restock decision (whether returned items were added back to stock) is not stored on return items; confirm this in product stock data before asserting stock impact.',
      createdAt: toIsoDateTime(record.createdAt),
      updatedAt: toIsoDateTime(record.updatedAt),
    };
  }

  // ---------------------------------------------------------------------------
  // Purchase requests
  // ---------------------------------------------------------------------------

  private async listPurchaseRequests(
    input: ListRecordsInput,
  ): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const base = this.dataSource
      .getRepository(PurchaseRequest)
      .createQueryBuilder('pr');

    if (input.search) {
      base.andWhere(
        `(LOWER(COALESCE(pr.observation, '')) LIKE :search
          OR LOWER(COALESCE(pr.demandeAchat, '')) LIKE :search
          OR EXISTS (
            SELECT 1 FROM purchase_request_items fri
            JOIN products fp ON fp.id = fri.productId
            WHERE fri.purchaseRequestId = pr.id AND LOWER(fp.name) LIKE :search
          ))`,
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.confirmed !== undefined) {
      base.andWhere('pr.confirmed = :confirmed', {
        confirmed: input.confirmed,
      });
    }
    if (input.dateFrom) {
      base.andWhere('pr.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      base.andWhere('pr.date <= :dateTo', { dateTo: input.dateTo });
    }
    if (input.productId) {
      base.andWhere(
        'EXISTS (SELECT 1 FROM purchase_request_items fri WHERE fri.purchaseRequestId = pr.id AND fri.productId = :productId)',
        { productId: input.productId },
      );
    }

    const total = await this.countDistinct(base, 'pr');
    const rows = await base
      .clone()
      .select('pr.id', 'id')
      .addSelect('pr.date', 'date')
      .addSelect('pr.observation', 'observation')
      .addSelect('pr.confirmed', 'confirmed')
      .addSelect('pr.demandeAchat', 'demandeAchat')
      .addSelect('pr.createdAt', 'createdAt')
      .addSelect('pr.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM purchase_request_items fri WHERE fri.purchaseRequestId = pr.id)',
        'itemCount',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fri.desiredStock), 0) FROM purchase_request_items fri WHERE fri.purchaseRequestId = pr.id)',
        'totalDesiredQuantity',
      )
      .orderBy('pr.date', 'DESC')
      .addOrderBy('pr.id', 'DESC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      date: toDateOnly(row.date),
      observation: row.observation ?? null,
      confirmed: toBoolean(row.confirmed),
      demandeAchat: row.demandeAchat ?? null,
      itemCount: toNumber(row.itemCount),
      totalDesiredQuantity: round2(toNumber(row.totalDesiredQuantity)),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('purchase_requests', total, items, input, {
      note: 'desiredStock is the quantity requested to purchase; purchase requests never change stock directly.',
    });
  }

  private async getPurchaseRequest(id: number) {
    const record = await this.dataSource
      .getRepository(PurchaseRequest)
      .findOne({
        where: { id },
        loadEagerRelations: false,
        relations: [
          'purchaseRequestItems',
          'purchaseRequestItems.product',
          'purchaseRequestItems.product.unit',
        ],
      });
    if (!record) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Purchase request with id ${id} was not found.`,
        'Use list_records with entity "purchase_requests" to find valid request ids.',
      );
    }

    const items = [...(record.purchaseRequestItems ?? [])]
      .sort((a, b) => a.id - b.id)
      .map((item) => ({
        id: item.id,
        product: mapNestedProduct(item.product),
        desiredStock: round2(toNumber(item.desiredStock)),
        createdAt: toIsoDateTime(item.createdAt),
        updatedAt: toIsoDateTime(item.updatedAt),
      }));

    const totalDesiredQuantity = items.reduce(
      (sum, item) => sum + item.desiredStock,
      0,
    );
    const documents = await this.documentsFor('purchase_requests', id);

    return {
      id: record.id,
      date: toDateOnly(record.date),
      observation: record.observation ?? null,
      confirmed: toBoolean(record.confirmed),
      demandeAchat: record.demandeAchat ?? null,
      items,
      itemCount: items.length,
      totalDesiredQuantity: round2(totalDesiredQuantity),
      documents,
      createdAt: toIsoDateTime(record.createdAt),
      updatedAt: toIsoDateTime(record.updatedAt),
    };
  }
}
