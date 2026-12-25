import { Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import { Warehouse } from '../../../configuration-module/entities/warehouse.entity';
import { Unit } from '../../../configuration-module/entities/unit.entity';
import { Tva } from '../../../tva-module/entities/tva.entity';
import { Family } from '../../../classification-module/entities/family.entity';
import { Subfamily } from '../../../classification-module/entities/subfamily.entity';
import { Category } from '../../../classification-module/entities/category.entity';
import { Supplier } from '../../../supplier-manufacturer-module/entities/supplier.entity';
import { Manufacturer } from '../../../supplier-manufacturer-module/entities/manufacturer.entity';
import { Product } from '../../../product-module/entities/product.entity';
import { ProductWarehouse } from '../../../product-module/entities/product-warehouse.entity';
import { StockChange } from '../../../product-module/entities/stock-change.entity';
import {
  buildCategoryPath,
  getProductStockStatus,
  round2,
  toDateOnly,
  toIsoDateTime,
  toNumber,
} from '../tools/ai-helpers';
import { AgentToolError } from '../tools/ai-tool.types';
import type {
  ListRecordsInput,
  ListRecordsResult,
  RecordEntity,
} from './query.types';

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function assertDateRange(dateFrom?: string, dateTo?: string): void {
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new AgentToolError(
      'INVALID_INPUT',
      'dateFrom must be earlier than or equal to dateTo.',
    );
  }
}

/**
 * Read-only queries for reference / master-data entities:
 * warehouses, families, subfamilies, categories, units, TVA, suppliers,
 * manufacturers and legacy stock-change records.
 *
 * Every projection is explicit: account fields are never selected or returned.
 */
@Injectable()
export class ReferenceQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async list(input: ListRecordsInput): Promise<ListRecordsResult> {
    switch (input.entity) {
      case 'warehouses':
        return this.listWarehouses(input);
      case 'suppliers':
        return this.listSuppliers(input);
      case 'manufacturers':
        return this.listManufacturers(input);
      case 'families':
        return this.listFamilies(input);
      case 'subfamilies':
        return this.listSubfamilies(input);
      case 'categories':
        return this.listCategories(input);
      case 'units':
        return this.listUnits(input);
      case 'tva':
        return this.listTva(input);
      case 'stock_changes':
        return this.listStockChanges(input);
      default:
        throw new AgentToolError(
          'INVALID_INPUT',
          `Entity "${input.entity}" is not handled by reference queries.`,
        );
    }
  }

  async get(entity: RecordEntity, id: number): Promise<unknown> {
    switch (entity) {
      case 'warehouses':
        return this.getWarehouse(id);
      case 'suppliers':
        return this.getSupplier(id);
      case 'manufacturers':
        return this.getManufacturer(id);
      case 'families':
        return this.getFamily(id);
      case 'subfamilies':
        return this.getSubfamily(id);
      case 'categories':
        return this.getCategory(id);
      case 'units':
        return this.getUnit(id);
      case 'tva':
        return this.getTva(id);
      case 'stock_changes':
        return this.getStockChange(id);
      default:
        throw new AgentToolError(
          'INVALID_INPUT',
          `Entity "${entity}" is not handled by reference queries.`,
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

  private async totalOf(
    qb: SelectQueryBuilder<any>,
    alias: string,
  ): Promise<number> {
    const row = await qb
      .clone()
      .select(`COUNT(DISTINCT ${alias}.id)`, 'total')
      .getRawOne();
    return toNumber(row?.total);
  }

  // ---------------------------------------------------------------------------
  // Warehouses
  // ---------------------------------------------------------------------------

  private async listWarehouses(input: ListRecordsInput): Promise<ListRecordsResult> {
    const qb = this.dataSource
      .getRepository(Warehouse)
      .createQueryBuilder('warehouse');
    if (input.search) {
      qb.andWhere(
        "LOWER(warehouse.name) LIKE :search OR LOWER(COALESCE(warehouse.address, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    const total = await this.totalOf(qb, 'warehouse');
    const rows = await qb
      .clone()
      .select('warehouse.id', 'id')
      .addSelect('warehouse.name', 'name')
      .addSelect('warehouse.address', 'address')
      .addSelect('warehouse.locationType', 'locationType')
      .addSelect('warehouse.lat', 'lat')
      .addSelect('warehouse.long', 'long')
      .addSelect('warehouse.createdAt', 'createdAt')
      .addSelect('warehouse.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM product_warehouses fpw WHERE fpw.warehouseId = warehouse.id)',
        'productCount',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fpw.stock), 0) FROM product_warehouses fpw WHERE fpw.warehouseId = warehouse.id)',
        'totalStockQuantity',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fpw.stock * fp.average_price), 0) FROM product_warehouses fpw JOIN products fp ON fp.id = fpw.productId WHERE fpw.warehouseId = warehouse.id)',
        'totalStockValue',
      )
      .orderBy('warehouse.name', 'ASC')
      .addOrderBy('warehouse.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      address: row.address ?? null,
      locationType: row.locationType ?? null,
      lat: nullableNumber(row.lat),
      long: nullableNumber(row.long),
      productCount: toNumber(row.productCount),
      totalStockQuantity: round2(toNumber(row.totalStockQuantity)),
      totalStockValue: round2(toNumber(row.totalStockValue)),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('warehouses', total, items, input);
  }

  private async getWarehouse(id: number) {
    const warehouse = await this.dataSource
      .getRepository(Warehouse)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!warehouse) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Warehouse with id ${id} was not found.`,
        'Use list_records with entity "warehouses" to find valid ids.',
      );
    }

    const rows = await this.dataSource
      .getRepository(ProductWarehouse)
      .createQueryBuilder('pw')
      .innerJoin('pw.product', 'product')
      .leftJoin('product.unit', 'unit')
      .leftJoin('product.category', 'category')
      .leftJoin('category.subfamily', 'subfamily')
      .leftJoin('subfamily.family', 'family')
      .where('pw.warehouseId = :id', { id })
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('product.stock', 'productTotalStock')
      .addSelect('product.minimumStock', 'minimumStock')
      .addSelect('product.averagePrice', 'averagePrice')
      .addSelect('product.createdAt', 'productCreatedAt')
      .addSelect('pw.stock', 'warehouseStock')
      .addSelect('unit.name', 'unitName')
      .addSelect('category.name', 'categoryName')
      .addSelect('subfamily.name', 'subfamilyName')
      .addSelect('family.name', 'familyName')
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .getRawMany();

    const products = rows.map((row) => {
      const warehouseStock = toNumber(row.warehouseStock);
      const minimumStock = toNumber(row.minimumStock);
      const averagePrice = toNumber(row.averagePrice);
      return {
        productId: toNumber(row.productId),
        productName: row.productName,
        unit: row.unitName ?? null,
        categoryPath: buildCategoryPath(
          row.familyName,
          row.subfamilyName,
          row.categoryName,
        ),
        warehouseStock: round2(warehouseStock),
        totalProductStock: round2(toNumber(row.productTotalStock)),
        minimumStock: round2(minimumStock),
        stockStatus: getProductStockStatus(warehouseStock, minimumStock),
        averagePrice: round2(averagePrice),
        warehouseStockValue: round2(warehouseStock * averagePrice),
      };
    });

    return {
      id: warehouse.id,
      name: warehouse.name,
      address: warehouse.address ?? null,
      locationType: warehouse.locationType,
      lat: nullableNumber(warehouse.lat),
      long: nullableNumber(warehouse.long),
      createdAt: toIsoDateTime(warehouse.createdAt),
      updatedAt: toIsoDateTime(warehouse.updatedAt),
      summary: {
        productCount: products.length,
        totalStockQuantity: round2(
          products.reduce((sum, row) => sum + row.warehouseStock, 0),
        ),
        totalStockValue: round2(
          products.reduce((sum, row) => sum + row.warehouseStockValue, 0),
        ),
      },
      products,
      note: 'products lists every product associated with this warehouse and its quantity in this warehouse. Use get_warehouse_stock for a paginated, filtered view.',
    };
  }

  // ---------------------------------------------------------------------------
  // Suppliers / manufacturers
  // ---------------------------------------------------------------------------

  private async listSuppliers(input: ListRecordsInput): Promise<ListRecordsResult> {
    const qb = this.dataSource
      .getRepository(Supplier)
      .createQueryBuilder('supplier');
    if (input.search) {
      qb.andWhere(
        "LOWER(supplier.name) LIKE :search OR LOWER(COALESCE(supplier.contact, '')) LIKE :search OR LOWER(COALESCE(supplier.address, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    const total = await this.totalOf(qb, 'supplier');
    const rows = await qb
      .clone()
      .select('supplier.id', 'id')
      .addSelect('supplier.name', 'name')
      .addSelect('supplier.contact', 'contact')
      .addSelect('supplier.address', 'address')
      .addSelect('supplier.locationType', 'locationType')
      .addSelect('supplier.lat', 'lat')
      .addSelect('supplier.long', 'long')
      .addSelect('supplier.createdAt', 'createdAt')
      .addSelect('supplier.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM product_suppliers fps WHERE fps.supplierId = supplier.id)',
        'productCount',
      )
      .orderBy('supplier.name', 'ASC')
      .addOrderBy('supplier.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      contact: row.contact ?? null,
      address: row.address ?? null,
      locationType: row.locationType ?? null,
      lat: nullableNumber(row.lat),
      long: nullableNumber(row.long),
      productCount: toNumber(row.productCount),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('suppliers', total, items, input);
  }

  private async getSupplier(id: number) {
    const supplier = await this.dataSource
      .getRepository(Supplier)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!supplier) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Supplier with id ${id} was not found.`,
        'Use list_records with entity "suppliers" to find valid ids.',
      );
    }

    const rows = await this.dataSource
      .getRepository(Supplier)
      .createQueryBuilder('supplier')
      .innerJoin('supplier.products', 'product')
      .leftJoin('product.unit', 'unit')
      .leftJoin('product.category', 'category')
      .leftJoin('category.subfamily', 'subfamily')
      .leftJoin('subfamily.family', 'family')
      .where('supplier.id = :id', { id })
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('product.stock', 'stock')
      .addSelect('product.minimumStock', 'minimumStock')
      .addSelect('product.averagePrice', 'averagePrice')
      .addSelect('unit.name', 'unitName')
      .addSelect('category.name', 'categoryName')
      .addSelect('subfamily.name', 'subfamilyName')
      .addSelect('family.name', 'familyName')
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .getRawMany();

    return {
      id: supplier.id,
      name: supplier.name,
      contact: supplier.contact ?? null,
      address: supplier.address ?? null,
      locationType: supplier.locationType,
      lat: nullableNumber(supplier.lat),
      long: nullableNumber(supplier.long),
      createdAt: toIsoDateTime(supplier.createdAt),
      updatedAt: toIsoDateTime(supplier.updatedAt),
      products: rows.map((row) => this.mapLinkedProduct(row)),
    };
  }

  private async listManufacturers(
    input: ListRecordsInput,
  ): Promise<ListRecordsResult> {
    const qb = this.dataSource
      .getRepository(Manufacturer)
      .createQueryBuilder('manufacturer');
    if (input.search) {
      qb.andWhere(
        "LOWER(manufacturer.name) LIKE :search OR LOWER(COALESCE(manufacturer.contact, '')) LIKE :search OR LOWER(COALESCE(manufacturer.address, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    const total = await this.totalOf(qb, 'manufacturer');
    const rows = await qb
      .clone()
      .select('manufacturer.id', 'id')
      .addSelect('manufacturer.name', 'name')
      .addSelect('manufacturer.contact', 'contact')
      .addSelect('manufacturer.address', 'address')
      .addSelect('manufacturer.locationType', 'locationType')
      .addSelect('manufacturer.lat', 'lat')
      .addSelect('manufacturer.long', 'long')
      .addSelect('manufacturer.createdAt', 'createdAt')
      .addSelect('manufacturer.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM product_manufacturers fpm WHERE fpm.manufacturerId = manufacturer.id)',
        'productCount',
      )
      .orderBy('manufacturer.name', 'ASC')
      .addOrderBy('manufacturer.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      contact: row.contact ?? null,
      address: row.address ?? null,
      locationType: row.locationType ?? null,
      lat: nullableNumber(row.lat),
      long: nullableNumber(row.long),
      productCount: toNumber(row.productCount),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('manufacturers', total, items, input);
  }

  private async getManufacturer(id: number) {
    const manufacturer = await this.dataSource
      .getRepository(Manufacturer)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!manufacturer) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Manufacturer with id ${id} was not found.`,
        'Use list_records with entity "manufacturers" to find valid ids.',
      );
    }

    const rows = await this.dataSource
      .getRepository(Manufacturer)
      .createQueryBuilder('manufacturer')
      .innerJoin('manufacturer.products', 'product')
      .leftJoin('product.unit', 'unit')
      .leftJoin('product.category', 'category')
      .leftJoin('category.subfamily', 'subfamily')
      .leftJoin('subfamily.family', 'family')
      .where('manufacturer.id = :id', { id })
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('product.stock', 'stock')
      .addSelect('product.minimumStock', 'minimumStock')
      .addSelect('product.averagePrice', 'averagePrice')
      .addSelect('unit.name', 'unitName')
      .addSelect('category.name', 'categoryName')
      .addSelect('subfamily.name', 'subfamilyName')
      .addSelect('family.name', 'familyName')
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .getRawMany();

    return {
      id: manufacturer.id,
      name: manufacturer.name,
      contact: manufacturer.contact ?? null,
      address: manufacturer.address ?? null,
      locationType: manufacturer.locationType,
      lat: nullableNumber(manufacturer.lat),
      long: nullableNumber(manufacturer.long),
      createdAt: toIsoDateTime(manufacturer.createdAt),
      updatedAt: toIsoDateTime(manufacturer.updatedAt),
      products: rows.map((row) => this.mapLinkedProduct(row)),
    };
  }

  private mapLinkedProduct(row: Record<string, unknown>) {
    const stock = toNumber(row.stock);
    const minimumStock = toNumber(row.minimumStock);
    const averagePrice = toNumber(row.averagePrice);
    return {
      id: toNumber(row.productId),
      name: row.productName,
      unit: row.unitName ?? null,
      categoryPath: buildCategoryPath(
        row.familyName,
        row.subfamilyName,
        row.categoryName,
      ),
      stock: round2(stock),
      minimumStock: round2(minimumStock),
      stockStatus: getProductStockStatus(stock, minimumStock),
      averagePrice: round2(averagePrice),
      stockValue: round2(stock * averagePrice),
    };
  }

  /**
   * Lists every product linked to a classification node or unit, with the
   * same compact product projection used by supplier/manufacturer details.
   */
  private async getLinkedProducts(filter: {
    categoryId?: number;
    subfamilyId?: number;
    familyId?: number;
    unitId?: number;
  }) {
    const qb = this.dataSource
      .getRepository(Product)
      .createQueryBuilder('product')
      .leftJoin('product.unit', 'unit')
      .leftJoin('product.category', 'category')
      .leftJoin('category.subfamily', 'subfamily')
      .leftJoin('subfamily.family', 'family');

    if (filter.categoryId !== undefined) {
      qb.where('category.id = :categoryId', {
        categoryId: filter.categoryId,
      });
    } else if (filter.subfamilyId !== undefined) {
      qb.where('subfamily.id = :subfamilyId', {
        subfamilyId: filter.subfamilyId,
      });
    } else if (filter.familyId !== undefined) {
      qb.where('family.id = :familyId', { familyId: filter.familyId });
    } else if (filter.unitId !== undefined) {
      qb.where('unit.id = :unitId', { unitId: filter.unitId });
    }

    const rows = await qb
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('product.stock', 'stock')
      .addSelect('product.minimumStock', 'minimumStock')
      .addSelect('product.averagePrice', 'averagePrice')
      .addSelect('unit.name', 'unitName')
      .addSelect('category.name', 'categoryName')
      .addSelect('subfamily.name', 'subfamilyName')
      .addSelect('family.name', 'familyName')
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .getRawMany();

    return rows.map((row) => this.mapLinkedProduct(row));
  }

  // ---------------------------------------------------------------------------
  // Classification: families, subfamilies, categories
  // ---------------------------------------------------------------------------

  private async listFamilies(input: ListRecordsInput): Promise<ListRecordsResult> {
    const qb = this.dataSource
      .getRepository(Family)
      .createQueryBuilder('family');
    if (input.search) {
      qb.andWhere('LOWER(family.name) LIKE :search', {
        search: `%${input.search.toLowerCase()}%`,
      });
    }
    const total = await this.totalOf(qb, 'family');
    const rows = await qb
      .clone()
      .select('family.id', 'id')
      .addSelect('family.name', 'name')
      .addSelect('family.createdAt', 'createdAt')
      .addSelect('family.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM subfamilies fsf WHERE fsf.familyId = family.id)',
        'subfamilyCount',
      )
      .addSelect(
        '(SELECT COUNT(*) FROM categories fc JOIN subfamilies fsf ON fsf.id = fc.subfamilyId WHERE fsf.familyId = family.id)',
        'categoryCount',
      )
      .addSelect(
        '(SELECT COUNT(*) FROM products fp JOIN categories fc ON fc.id = fp.categoryId JOIN subfamilies fsf ON fsf.id = fc.subfamilyId WHERE fsf.familyId = family.id)',
        'productCount',
      )
      .orderBy('family.name', 'ASC')
      .addOrderBy('family.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      subfamilyCount: toNumber(row.subfamilyCount),
      categoryCount: toNumber(row.categoryCount),
      productCount: toNumber(row.productCount),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));
    return this.result('families', total, items, input);
  }

  private async getFamily(id: number) {
    const family = await this.dataSource.getRepository(Family).findOne({
      where: { id },
      relations: ['subfamilies', 'subfamilies.categories'],
      loadEagerRelations: false,
    });
    if (!family) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Family with id ${id} was not found.`,
        'Use list_records with entity "families" to find valid ids.',
      );
    }

    const products = await this.getLinkedProducts({ familyId: id });

    return {
      id: family.id,
      name: family.name,
      createdAt: toIsoDateTime(family.createdAt),
      updatedAt: toIsoDateTime(family.updatedAt),
      subfamilies: [...(family.subfamilies ?? [])]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((subfamily) => ({
          id: subfamily.id,
          name: subfamily.name,
          createdAt: toIsoDateTime(subfamily.createdAt),
          updatedAt: toIsoDateTime(subfamily.updatedAt),
          categories: [...(subfamily.categories ?? [])]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((category) => ({
              id: category.id,
              name: category.name,
              createdAt: toIsoDateTime(category.createdAt),
              updatedAt: toIsoDateTime(category.updatedAt),
            })),
        })),
      productCount: products.length,
      products,
    };
  }

  private async listSubfamilies(
    input: ListRecordsInput,
  ): Promise<ListRecordsResult> {
    const qb = this.dataSource
      .getRepository(Subfamily)
      .createQueryBuilder('subfamily')
      .leftJoin('subfamily.family', 'family');
    if (input.search) {
      qb.andWhere(
        "LOWER(subfamily.name) LIKE :search OR LOWER(COALESCE(family.name, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    const total = await this.totalOf(qb, 'subfamily');
    const rows = await qb
      .clone()
      .select('subfamily.id', 'id')
      .addSelect('subfamily.name', 'name')
      .addSelect('family.id', 'familyId')
      .addSelect('family.name', 'familyName')
      .addSelect('subfamily.createdAt', 'createdAt')
      .addSelect('subfamily.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM categories fc WHERE fc.subfamilyId = subfamily.id)',
        'categoryCount',
      )
      .addSelect(
        '(SELECT COUNT(*) FROM products fp JOIN categories fc ON fc.id = fp.categoryId WHERE fc.subfamilyId = subfamily.id)',
        'productCount',
      )
      .orderBy('subfamily.name', 'ASC')
      .addOrderBy('subfamily.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      family:
        row.familyId === null || row.familyId === undefined
          ? null
          : { id: toNumber(row.familyId), name: row.familyName },
      categoryCount: toNumber(row.categoryCount),
      productCount: toNumber(row.productCount),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));
    return this.result('subfamilies', total, items, input);
  }

  private async getSubfamily(id: number) {
    const subfamily = await this.dataSource.getRepository(Subfamily).findOne({
      where: { id },
      relations: ['family', 'categories'],
      loadEagerRelations: false,
    });
    if (!subfamily) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Subfamily with id ${id} was not found.`,
        'Use list_records with entity "subfamilies" to find valid ids.',
      );
    }
    const products = await this.getLinkedProducts({ subfamilyId: id });

    return {
      id: subfamily.id,
      name: subfamily.name,
      family: subfamily.family
        ? { id: subfamily.family.id, name: subfamily.family.name }
        : null,
      createdAt: toIsoDateTime(subfamily.createdAt),
      updatedAt: toIsoDateTime(subfamily.updatedAt),
      categories: [...(subfamily.categories ?? [])]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((category) => ({
          id: category.id,
          name: category.name,
          createdAt: toIsoDateTime(category.createdAt),
          updatedAt: toIsoDateTime(category.updatedAt),
        })),
      productCount: products.length,
      products,
    };
  }

  private async listCategories(input: ListRecordsInput): Promise<ListRecordsResult> {
    const qb = this.dataSource
      .getRepository(Category)
      .createQueryBuilder('category')
      .leftJoin('category.subfamily', 'subfamily')
      .leftJoin('subfamily.family', 'family');
    if (input.search) {
      qb.andWhere(
        "LOWER(category.name) LIKE :search OR LOWER(COALESCE(subfamily.name, '')) LIKE :search OR LOWER(COALESCE(family.name, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    const total = await this.totalOf(qb, 'category');
    const rows = await qb
      .clone()
      .select('category.id', 'id')
      .addSelect('category.name', 'name')
      .addSelect('subfamily.id', 'subfamilyId')
      .addSelect('subfamily.name', 'subfamilyName')
      .addSelect('family.id', 'familyId')
      .addSelect('family.name', 'familyName')
      .addSelect('category.createdAt', 'createdAt')
      .addSelect('category.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM products fp WHERE fp.categoryId = category.id)',
        'productCount',
      )
      .orderBy('category.name', 'ASC')
      .addOrderBy('category.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      subfamily:
        row.subfamilyId === null || row.subfamilyId === undefined
          ? null
          : { id: toNumber(row.subfamilyId), name: row.subfamilyName },
      family:
        row.familyId === null || row.familyId === undefined
          ? null
          : { id: toNumber(row.familyId), name: row.familyName },
      productCount: toNumber(row.productCount),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));
    return this.result('categories', total, items, input);
  }

  private async getCategory(id: number) {
    const category = await this.dataSource.getRepository(Category).findOne({
      where: { id },
      relations: ['subfamily', 'subfamily.family'],
      loadEagerRelations: false,
    });
    if (!category) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Category with id ${id} was not found.`,
        'Use list_records with entity "categories" to find valid ids.',
      );
    }
    const products = await this.getLinkedProducts({ categoryId: id });

    return {
      id: category.id,
      name: category.name,
      subfamily: category.subfamily
        ? { id: category.subfamily.id, name: category.subfamily.name }
        : null,
      family: category.subfamily?.family
        ? {
            id: category.subfamily.family.id,
            name: category.subfamily.family.name,
          }
        : null,
      createdAt: toIsoDateTime(category.createdAt),
      updatedAt: toIsoDateTime(category.updatedAt),
      productCount: products.length,
      products,
    };
  }

  // ---------------------------------------------------------------------------
  // Units and TVA
  // ---------------------------------------------------------------------------

  private async listUnits(input: ListRecordsInput): Promise<ListRecordsResult> {
    const qb = this.dataSource.getRepository(Unit).createQueryBuilder('unit');
    if (input.search) {
      qb.andWhere('LOWER(unit.name) LIKE :search', {
        search: `%${input.search.toLowerCase()}%`,
      });
    }
    const total = await this.totalOf(qb, 'unit');
    const rows = await qb
      .clone()
      .select('unit.id', 'id')
      .addSelect('unit.name', 'name')
      .addSelect('unit.createdAt', 'createdAt')
      .addSelect('unit.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM products fp WHERE fp.unitId = unit.id)',
        'productCount',
      )
      .orderBy('unit.name', 'ASC')
      .addOrderBy('unit.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      productCount: toNumber(row.productCount),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));
    return this.result('units', total, items, input);
  }

  private async getUnit(id: number) {
    const unit = await this.dataSource
      .getRepository(Unit)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!unit) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Unit with id ${id} was not found.`,
        'Use list_records with entity "units" to find valid ids.',
      );
    }
    const products = await this.getLinkedProducts({ unitId: id });
    return {
      id: unit.id,
      name: unit.name,
      createdAt: toIsoDateTime(unit.createdAt),
      updatedAt: toIsoDateTime(unit.updatedAt),
      productCount: products.length,
      products,
    };
  }

  private async listTva(input: ListRecordsInput): Promise<ListRecordsResult> {
    const qb = this.dataSource.getRepository(Tva).createQueryBuilder('tva');
    if (input.search) {
      qb.andWhere('CAST(tva.amount AS CHAR) LIKE :search', {
        search: `%${input.search}%`,
      });
    }
    const total = await this.totalOf(qb, 'tva');
    const rows = await qb
      .clone()
      .select('tva.id', 'id')
      .addSelect('tva.amount', 'amount')
      .addSelect(
        '(SELECT COUNT(*) FROM products fp WHERE fp.tvaId = tva.id)',
        'productCount',
      )
      .orderBy('tva.amount', 'ASC')
      .addOrderBy('tva.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      amount: round2(toNumber(row.amount)),
      productCount: toNumber(row.productCount),
    }));
    return this.result('tva', total, items, input);
  }

  private async getTva(id: number) {
    const tva = await this.dataSource
      .getRepository(Tva)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!tva) {
      throw new AgentToolError(
        'NOT_FOUND',
        `TVA rate with id ${id} was not found.`,
        'Use list_records with entity "tva" to find valid ids.',
      );
    }
    const rows = await this.dataSource
      .getRepository(Tva)
      .createQueryBuilder('tva')
      .innerJoin('tva.products', 'product')
      .leftJoin('product.unit', 'unit')
      .where('tva.id = :id', { id })
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('product.stock', 'stock')
      .addSelect('product.minimumStock', 'minimumStock')
      .addSelect('product.averagePrice', 'averagePrice')
      .addSelect('unit.name', 'unitName')
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .getRawMany();

    return {
      id: tva.id,
      amount: round2(toNumber(tva.amount)),
      products: rows.map((row) => {
        const stock = toNumber(row.stock);
        const minimumStock = toNumber(row.minimumStock);
        const averagePrice = toNumber(row.averagePrice);
        return {
          id: toNumber(row.productId),
          name: row.productName,
          unit: row.unitName ?? null,
          stock: round2(stock),
          minimumStock: round2(minimumStock),
          stockStatus: getProductStockStatus(stock, minimumStock),
          averagePrice: round2(averagePrice),
          stockValue: round2(stock * averagePrice),
        };
      }),
    };
  }

  // ---------------------------------------------------------------------------
  // Stock changes (legacy stock ledger)
  // ---------------------------------------------------------------------------

  private async listStockChanges(
    input: ListRecordsInput,
  ): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const qb = this.dataSource
      .getRepository(StockChange)
      .createQueryBuilder('sc')
      .leftJoin('sc.product', 'product')
      .leftJoin('product.unit', 'unit');

    if (input.search) {
      qb.andWhere(
        "LOWER(product.name) LIKE :search OR LOWER(COALESCE(sc.referenceType, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.productId) {
      qb.andWhere('product.id = :productId', { productId: input.productId });
    }
    if (input.source) {
      qb.andWhere('sc.source = :source', { source: input.source });
    }
    if (input.dateFrom) {
      qb.andWhere('sc.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      qb.andWhere('sc.date <= :dateTo', { dateTo: input.dateTo });
    }

    const totalRow = await qb
      .clone()
      .select('COUNT(DISTINCT sc.id)', 'total')
      .getRawOne();
    const total = toNumber(totalRow?.total);

    const rows = await qb
      .clone()
      .select('sc.id', 'id')
      .addSelect('sc.date', 'date')
      .addSelect('sc.source', 'source')
      .addSelect('sc.change', 'change')
      .addSelect('sc.newStock', 'newStock')
      .addSelect('sc.referenceId', 'referenceId')
      .addSelect('sc.referenceType', 'referenceType')
      .addSelect('sc.createdAt', 'createdAt')
      .addSelect('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('unit.name', 'unitName')
      .orderBy('sc.date', 'DESC')
      .addOrderBy('sc.id', 'DESC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      date: toDateOnly(row.date),
      source: row.source,
      change: round2(toNumber(row.change)),
      newStock: round2(toNumber(row.newStock)),
      referenceId:
        row.referenceId === null || row.referenceId === undefined
          ? null
          : toNumber(row.referenceId),
      referenceType: row.referenceType ?? null,
      product:
        row.productId === null || row.productId === undefined
          ? null
          : {
              id: toNumber(row.productId),
              name: row.productName,
              unit: row.unitName ?? null,
            },
      createdAt: toIsoDateTime(row.createdAt),
    }));

    return this.result('stock_changes', total, items, input, {
      note: 'StockChange is a sparse legacy ledger; prefer get_stock_movements for confirmed document-based history.',
    });
  }

  private async getStockChange(id: number) {
    const stockChange = await this.dataSource
      .getRepository(StockChange)
      .findOne({
        where: { id },
        relations: ['product', 'product.unit'],
        loadEagerRelations: false,
      });
    if (!stockChange) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Stock change with id ${id} was not found.`,
        'Use list_records with entity "stock_changes" to find valid ids.',
      );
    }
    return {
      id: stockChange.id,
      date: toDateOnly(stockChange.date),
      source: stockChange.source,
      change: round2(toNumber(stockChange.change)),
      newStock: round2(toNumber(stockChange.newStock)),
      referenceId: stockChange.referenceId ?? null,
      referenceType: stockChange.referenceType ?? null,
      product: stockChange.product
        ? {
            id: stockChange.product.id,
            name: stockChange.product.name,
            stock: round2(toNumber(stockChange.product.stock)),
            minimumStock: round2(toNumber(stockChange.product.minimumStock)),
            averagePrice: round2(toNumber(stockChange.product.averagePrice)),
            unit: stockChange.product.unit?.name ?? null,
          }
        : null,
      createdAt: toIsoDateTime(stockChange.createdAt),
    };
  }
}
