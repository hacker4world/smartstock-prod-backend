import { Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import { Product } from '../../../product-module/entities/product.entity';
import { ProductWarehouse } from '../../../product-module/entities/product-warehouse.entity';
import { Warehouse } from '../../../configuration-module/entities/warehouse.entity';
import { Supplier } from '../../../supplier-manufacturer-module/entities/supplier.entity';
import { Manufacturer } from '../../../supplier-manufacturer-module/entities/manufacturer.entity';
import { Import } from '../../../import-export-module/entities/import.entity';
import {
  Export,
  ExportType,
} from '../../../import-export-module/entities/export.entity';
import { Return } from '../../../request-return-module/entities/return.entity';
import { AgentToolError } from '../tools/ai-tool.types';
import {
  buildCategoryPath,
  getProductStockStatus,
  round2,
  toDateOnly,
  toIsoDateTime,
  toNumber,
} from '../tools/ai-helpers';

export type StockStatusFilter =
  | 'out_of_stock'
  | 'limited'
  | 'negative'
  | 'healthy';

export type ProductSortField =
  | 'name'
  | 'stock'
  | 'minimum_stock'
  | 'average_price'
  | 'stock_value'
  | 'created_at'
  | 'warehouse_stock';

export type WarehouseStockSortField =
  | 'name'
  | 'stock'
  | 'minimum_stock'
  | 'average_price'
  | 'stock_value';

export interface SearchProductsInput {
  search?: string;
  categoryId?: number;
  subfamilyId?: number;
  familyId?: number;
  warehouseId?: number;
  supplierId?: number;
  manufacturerId?: number;
  stockStatus?: StockStatusFilter;
  minStock?: number;
  maxStock?: number;
  minPrice?: number;
  maxPrice?: number;
  sortBy: ProductSortField;
  sortOrder: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface GetProductInput {
  productId?: number;
  name?: string;
}

export interface GetWarehouseStockInput {
  warehouseId: number;
  search?: string;
  categoryId?: number;
  familyId?: number;
  stockStatus?: StockStatusFilter;
  sortBy: WarehouseStockSortField;
  sortOrder: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface GetStockMovementsInput {
  productId: number;
  warehouseId?: number;
  dateFrom?: string;
  dateTo?: string;
  includePending: boolean;
  limit: number;
  offset: number;
}

export interface GetStockHealthInput {
  warehouseId?: number;
  categoryId?: number;
  familyId?: number;
  supplierId?: number;
  groupBy?: 'category' | 'warehouse';
  limit: number;
}

const PRODUCT_SORT_SQL: Record<ProductSortField, string> = {
  name: 'product.name',
  stock: 'product.stock',
  minimum_stock: 'product.minimumStock',
  average_price: 'product.averagePrice',
  stock_value: 'product.stock * product.averagePrice',
  created_at: 'product.createdAt',
  warehouse_stock: 'warehouseStock.stock',
};

const WAREHOUSE_STOCK_SORT_SQL: Record<WarehouseStockSortField, string> = {
  name: 'product.name',
  stock: 'pw.stock',
  minimum_stock: 'product.minimumStock',
  average_price: 'product.averagePrice',
  stock_value: 'pw.stock * product.averagePrice',
};

@Injectable()
export class InventoryQueryService {
  constructor(private readonly dataSource: DataSource) {}

  private get productRepo() {
    return this.dataSource.getRepository(Product);
  }

  private get productWarehouseRepo() {
    return this.dataSource.getRepository(ProductWarehouse);
  }

  private get warehouseRepo() {
    return this.dataSource.getRepository(Warehouse);
  }

  private applyProductCategoryJoins(
    qb: SelectQueryBuilder<any>,
  ): SelectQueryBuilder<any> {
    return qb
      .leftJoin('product.category', 'category')
      .leftJoin('category.subfamily', 'subfamily')
      .leftJoin('subfamily.family', 'family')
      .leftJoin('product.unit', 'unit');
  }

  private applyProductStatusFilter(
    qb: SelectQueryBuilder<any>,
    stockExpr: string,
    minimumStockExpr: string,
    status?: StockStatusFilter,
  ): void {
    if (!status) {
      return;
    }

    switch (status) {
      case 'out_of_stock':
        qb.andWhere(`${stockExpr} = 0`);
        break;
      case 'limited':
        qb.andWhere(`${stockExpr} < ${minimumStockExpr}`);
        break;
      case 'negative':
        qb.andWhere(`${stockExpr} < 0`);
        break;
      case 'healthy':
        qb.andWhere(`${stockExpr} > 0 AND ${stockExpr} >= ${minimumStockExpr}`);
        break;
    }
  }

  private applySupplierFilter(
    qb: SelectQueryBuilder<any>,
    supplierId?: number,
  ): void {
    if (!supplierId) {
      return;
    }
    qb.andWhere(
      'EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.productId = product.id AND ps.supplierId = :supplierId)',
      { supplierId },
    );
  }

  async searchProducts(input: SearchProductsInput) {
    if (input.sortBy === 'warehouse_stock' && !input.warehouseId) {
      throw new AgentToolError(
        'INVALID_INPUT',
        'sortBy "warehouse_stock" requires warehouseId to be provided.',
      );
    }

    const buildBase = () => {
      const qb = this.applyProductCategoryJoins(
        this.productRepo.createQueryBuilder('product'),
      );

      if (input.warehouseId) {
        qb.innerJoin(
          'product.warehouseStocks',
          'warehouseStock',
          'warehouseStock.warehouseId = :warehouseId',
          { warehouseId: input.warehouseId },
        ).leftJoin('warehouseStock.warehouse', 'warehouse');
      }

      if (input.search) {
        qb.andWhere('LOWER(product.name) LIKE :search', {
          search: `%${input.search.toLowerCase()}%`,
        });
      }
      if (input.categoryId) {
        qb.andWhere('category.id = :categoryId', {
          categoryId: input.categoryId,
        });
      }
      if (input.subfamilyId) {
        qb.andWhere('subfamily.id = :subfamilyId', {
          subfamilyId: input.subfamilyId,
        });
      }
      if (input.familyId) {
        qb.andWhere('family.id = :familyId', { familyId: input.familyId });
      }
      this.applySupplierFilter(qb, input.supplierId);
      if (input.manufacturerId) {
        qb.andWhere(
          'EXISTS (SELECT 1 FROM product_manufacturers pm WHERE pm.productId = product.id AND pm.manufacturerId = :manufacturerId)',
          { manufacturerId: input.manufacturerId },
        );
      }
      this.applyProductStatusFilter(
        qb,
        'product.stock',
        'product.minimumStock',
        input.stockStatus,
      );
      if (input.minStock !== undefined) {
        qb.andWhere('product.stock >= :minStock', {
          minStock: input.minStock,
        });
      }
      if (input.maxStock !== undefined) {
        qb.andWhere('product.stock <= :maxStock', {
          maxStock: input.maxStock,
        });
      }
      if (input.minPrice !== undefined) {
        qb.andWhere('product.averagePrice >= :minPrice', {
          minPrice: input.minPrice,
        });
      }
      if (input.maxPrice !== undefined) {
        qb.andWhere('product.averagePrice <= :maxPrice', {
          maxPrice: input.maxPrice,
        });
      }

      return qb;
    };

    const countRow = await buildBase().select('COUNT(*)', 'total').getRawOne();
    const total = toNumber(countRow?.total);

    const direction = input.sortOrder === 'desc' ? 'DESC' : 'ASC';
    const rows = await buildBase()
      .select('product.id', 'id')
      .addSelect('product.name', 'name')
      .addSelect('product.stock', 'stock')
      .addSelect('product.minimumStock', 'minimumStock')
      .addSelect('product.averagePrice', 'averagePrice')
      .addSelect('product.createdAt', 'createdAt')
      .addSelect('unit.id', 'unitId')
      .addSelect('unit.name', 'unitName')
      .addSelect('category.id', 'categoryId')
      .addSelect('category.name', 'categoryName')
      .addSelect('subfamily.id', 'subfamilyId')
      .addSelect('subfamily.name', 'subfamilyName')
      .addSelect('family.id', 'familyId')
      .addSelect('family.name', 'familyName')
      .addSelect(
        input.warehouseId ? 'warehouseStock.stock' : 'NULL',
        'warehouseStock',
      )
      .addSelect(input.warehouseId ? 'warehouse.id' : 'NULL', 'warehouseId')
      .addSelect(input.warehouseId ? 'warehouse.name' : 'NULL', 'warehouseName')
      .orderBy(PRODUCT_SORT_SQL[input.sortBy], direction)
      .addOrderBy('product.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => {
      const stock = toNumber(row.stock);
      const minimumStock = toNumber(row.minimumStock);
      const averagePrice = toNumber(row.averagePrice);
      const base: Record<string, unknown> = {
        id: toNumber(row.id),
        name: row.name,
        categoryId:
          row.categoryId === null || row.categoryId === undefined
            ? null
            : toNumber(row.categoryId),
        categoryPath: buildCategoryPath(
          row.familyName,
          row.subfamilyName,
          row.categoryName,
        ),
        unit: row.unitName ?? null,
        stock: round2(stock),
        minimumStock: round2(minimumStock),
        stockStatus: getProductStockStatus(stock, minimumStock),
        averagePrice: round2(averagePrice),
        stockValue: round2(stock * averagePrice),
        createdAt: toIsoDateTime(row.createdAt),
      };

      if (input.warehouseId) {
        base.warehouse = {
          id: toNumber(row.warehouseId),
          name: row.warehouseName,
        };
        base.warehouseStock = round2(toNumber(row.warehouseStock));
      }

      return base;
    });

    return {
      total,
      returned: items.length,
      hasMore: input.offset + items.length < total,
      limit: input.limit,
      offset: input.offset,
      note: 'stock is the total quantity across all linked warehouses. When warehouseId is provided, warehouseStock shows the quantity in that warehouse.',
      items,
    };
  }

  async getProduct(input: GetProductInput) {
    const productId = input.productId;
    const name = input.name?.trim();

    if (!productId && !name) {
      throw new AgentToolError(
        'INVALID_INPUT',
        'Provide either productId or name.',
        'Use search_products to find a product first.',
      );
    }

    const buildBase = () => {
      const qb = this.applyProductCategoryJoins(
        this.productRepo.createQueryBuilder('product'),
      )
        .leftJoin('product.tva', 'tva')
        .select('product.id', 'id')
        .addSelect('product.name', 'name')
        .addSelect('product.stock', 'stock')
        .addSelect('product.minimumStock', 'minimumStock')
        .addSelect('product.averagePrice', 'averagePrice')
        .addSelect('product.createdAt', 'createdAt')
        .addSelect('product.updatedAt', 'updatedAt')
        .addSelect('unit.id', 'unitId')
        .addSelect('unit.name', 'unitName')
        .addSelect('tva.id', 'tvaId')
        .addSelect('tva.amount', 'tvaAmount')
        .addSelect('category.id', 'categoryId')
        .addSelect('category.name', 'categoryName')
        .addSelect('subfamily.id', 'subfamilyId')
        .addSelect('subfamily.name', 'subfamilyName')
        .addSelect('family.id', 'familyId')
        .addSelect('family.name', 'familyName');

      if (productId) {
        qb.where('product.id = :productId', { productId });
      } else {
        qb.where('LOWER(product.name) = LOWER(:name)', { name });
      }

      return qb;
    };

    const rows = await buildBase().limit(2).getRawMany();
    if (rows.length === 0) {
      throw new AgentToolError(
        'NOT_FOUND',
        productId
          ? `Product with id ${productId} was not found.`
          : `No product named "${name}" was found.`,
        'Use search_products with a partial name to find candidates.',
      );
    }
    if (rows.length > 1) {
      const candidates = rows.map((row) => `#${row.id} ${row.name}`).join(', ');
      throw new AgentToolError(
        'AMBIGUOUS_PRODUCT',
        `Multiple products match the name "${name}": ${candidates}.`,
        'Call get_product again with the exact productId.',
      );
    }

    const row = rows[0];
    const resolvedId = toNumber(row.id);
    const stock = toNumber(row.stock);
    const minimumStock = toNumber(row.minimumStock);
    const averagePrice = toNumber(row.averagePrice);

    const [warehouseRows, supplierRows, manufacturerRows] = await Promise.all([
      this.productWarehouseRepo
        .createQueryBuilder('pw')
        .innerJoin('pw.warehouse', 'warehouse')
        .where('pw.productId = :productId', { productId: resolvedId })
        .select('warehouse.id', 'warehouseId')
        .addSelect('warehouse.name', 'warehouseName')
        .addSelect('warehouse.address', 'warehouseAddress')
        .addSelect('pw.stock', 'stock')
        .orderBy('warehouse.name', 'ASC')
        .addOrderBy('warehouse.id', 'ASC')
        .getRawMany(),
      this.dataSource
        .getRepository(Supplier)
        .createQueryBuilder('supplier')
        .innerJoin('supplier.products', 'product', 'product.id = :productId', {
          productId: resolvedId,
        })
        .select('supplier.id', 'id')
        .addSelect('supplier.name', 'name')
        .addSelect('supplier.contact', 'contact')
        .orderBy('supplier.name', 'ASC')
        .getRawMany(),
      this.dataSource
        .getRepository(Manufacturer)
        .createQueryBuilder('manufacturer')
        .innerJoin(
          'manufacturer.products',
          'product',
          'product.id = :productId',
          { productId: resolvedId },
        )
        .select('manufacturer.id', 'id')
        .addSelect('manufacturer.name', 'name')
        .addSelect('manufacturer.contact', 'contact')
        .orderBy('manufacturer.name', 'ASC')
        .getRawMany(),
    ]);

    const warehouseStocks = warehouseRows.map((wh) => {
      const warehouseStock = toNumber(wh.stock);
      return {
        warehouseId: toNumber(wh.warehouseId),
        warehouseName: wh.warehouseName,
        address: wh.warehouseAddress ?? null,
        stock: round2(warehouseStock),
        stockStatus: getProductStockStatus(warehouseStock, minimumStock),
      };
    });
    const warehouseStockSum = round2(
      warehouseStocks.reduce((sum, wh) => sum + wh.stock, 0),
    );

    return {
      id: resolvedId,
      name: row.name,
      stock: round2(stock),
      minimumStock: round2(minimumStock),
      stockStatus: getProductStockStatus(stock, minimumStock),
      averagePrice: round2(averagePrice),
      stockValue: round2(stock * averagePrice),
      unit:
        row.unitId !== null && row.unitId !== undefined
          ? { id: toNumber(row.unitId), name: row.unitName }
          : null,
      tva:
        row.tvaId !== null && row.tvaId !== undefined
          ? { id: toNumber(row.tvaId), amount: round2(toNumber(row.tvaAmount)) }
          : null,
      classification: {
        family:
          row.familyId !== null && row.familyId !== undefined
            ? { id: toNumber(row.familyId), name: row.familyName }
            : null,
        subfamily:
          row.subfamilyId !== null && row.subfamilyId !== undefined
            ? { id: toNumber(row.subfamilyId), name: row.subfamilyName }
            : null,
        category:
          row.categoryId !== null && row.categoryId !== undefined
            ? { id: toNumber(row.categoryId), name: row.categoryName }
            : null,
      },
      categoryPath: buildCategoryPath(
        row.familyName,
        row.subfamilyName,
        row.categoryName,
      ),
      warehouseStocks,
      warehouseStockSum,
      stockMatchesWarehouses:
        Math.abs(warehouseStockSum - round2(stock)) < 0.01,
      suppliers: supplierRows.map((s) => ({
        id: toNumber(s.id),
        name: s.name,
        contact: s.contact ?? null,
      })),
      manufacturers: manufacturerRows.map((m) => ({
        id: toNumber(m.id),
        name: m.name,
        contact: m.contact ?? null,
      })),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    };
  }

  async getWarehouseStock(input: GetWarehouseStockInput) {
    const warehouse = await this.warehouseRepo.findOne({
      where: { id: input.warehouseId },
    });
    if (!warehouse) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Warehouse with id ${input.warehouseId} was not found.`,
        'Use list_reference_data with resource "warehouses" to find valid warehouse ids.',
      );
    }

    const buildBase = () => {
      const qb = this.productWarehouseRepo
        .createQueryBuilder('pw')
        .innerJoin('pw.product', 'product')
        .where('pw.warehouseId = :warehouseId', {
          warehouseId: input.warehouseId,
        })
        .leftJoin('product.unit', 'unit')
        .leftJoin('product.category', 'category')
        .leftJoin('category.subfamily', 'subfamily')
        .leftJoin('subfamily.family', 'family');

      if (input.search) {
        qb.andWhere('LOWER(product.name) LIKE :search', {
          search: `%${input.search.toLowerCase()}%`,
        });
      }
      if (input.categoryId) {
        qb.andWhere('category.id = :categoryId', {
          categoryId: input.categoryId,
        });
      }
      if (input.familyId) {
        qb.andWhere('family.id = :familyId', { familyId: input.familyId });
      }
      this.applyProductStatusFilter(
        qb,
        'pw.stock',
        'product.minimumStock',
        input.stockStatus,
      );

      return qb;
    };

    const [countRow, summaryRow] = await Promise.all([
      buildBase().select('COUNT(*)', 'total').getRawOne(),
      buildBase()
        .select('COUNT(*)', 'totalProducts')
        .addSelect('COALESCE(SUM(pw.stock), 0)', 'totalQuantity')
        .addSelect(
          'COALESCE(SUM(pw.stock * product.averagePrice), 0)',
          'totalValue',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN pw.stock = 0 THEN 1 ELSE 0 END), 0)',
          'outOfStockCount',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN pw.stock < 0 THEN 1 ELSE 0 END), 0)',
          'negativeStockCount',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN pw.stock > 0 AND pw.stock < product.minimumStock THEN 1 ELSE 0 END), 0)',
          'lowStockCount',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN pw.stock < product.minimumStock THEN 1 ELSE 0 END), 0)',
          'belowMinimumCount',
        )
        .getRawOne(),
    ]);
    const total = toNumber(countRow?.total);

    const direction = input.sortOrder === 'desc' ? 'DESC' : 'ASC';
    const rows = await buildBase()
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('product.stock', 'productTotalStock')
      .addSelect('product.minimumStock', 'minimumStock')
      .addSelect('product.averagePrice', 'averagePrice')
      .addSelect('pw.stock', 'warehouseStock')
      .addSelect('unit.name', 'unitName')
      .addSelect('category.id', 'categoryId')
      .addSelect('category.name', 'categoryName')
      .addSelect('subfamily.name', 'subfamilyName')
      .addSelect('family.name', 'familyName')
      .orderBy(WAREHOUSE_STOCK_SORT_SQL[input.sortBy], direction)
      .addOrderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => {
      const warehouseStock = toNumber(row.warehouseStock);
      const minimumStock = toNumber(row.minimumStock);
      const averagePrice = toNumber(row.averagePrice);
      return {
        productId: toNumber(row.productId),
        productName: row.productName,
        categoryPath: buildCategoryPath(
          row.familyName,
          row.subfamilyName,
          row.categoryName,
        ),
        unit: row.unitName ?? null,
        warehouseStock: round2(warehouseStock),
        totalProductStock: round2(toNumber(row.productTotalStock)),
        minimumStock: round2(minimumStock),
        stockStatus: getProductStockStatus(warehouseStock, minimumStock),
        averagePrice: round2(averagePrice),
        warehouseStockValue: round2(warehouseStock * averagePrice),
      };
    });

    return {
      warehouse: {
        id: warehouse.id,
        name: warehouse.name,
        address: warehouse.address ?? null,
      },
      note: 'warehouseStock is the quantity held in this warehouse. stockStatus is computed by comparing warehouseStock with the product minimumStock.',
      summary: {
        totalProducts: toNumber(summaryRow?.totalProducts),
        totalQuantity: round2(toNumber(summaryRow?.totalQuantity)),
        totalValue: round2(toNumber(summaryRow?.totalValue)),
        outOfStockCount: toNumber(summaryRow?.outOfStockCount),
        lowStockCount: toNumber(summaryRow?.lowStockCount),
        negativeStockCount: toNumber(summaryRow?.negativeStockCount),
        belowMinimumCount: toNumber(summaryRow?.belowMinimumCount),
      },
      total,
      returned: items.length,
      hasMore: input.offset + items.length < total,
      limit: input.limit,
      offset: input.offset,
      items,
    };
  }

  async getStockHealth(input: GetStockHealthInput) {
    const scopeAlias = input.warehouseId ? 'pw' : 'product';
    const stockExpr = input.warehouseId ? 'pw.stock' : 'product.stock';

    let scopeWarehouse: { id: number; name: string } | null = null;
    if (input.warehouseId) {
      const warehouse = await this.warehouseRepo.findOne({
        where: { id: input.warehouseId },
      });
      if (!warehouse) {
        throw new AgentToolError(
          'NOT_FOUND',
          `Warehouse with id ${input.warehouseId} was not found.`,
          'Use list_reference_data with resource "warehouses" to find valid warehouse ids.',
        );
      }
      scopeWarehouse = { id: warehouse.id, name: warehouse.name };
    }

    const buildBase = () => {
      let qb: SelectQueryBuilder<any>;
      if (input.warehouseId) {
        qb = this.productWarehouseRepo
          .createQueryBuilder('pw')
          .innerJoin('pw.product', 'product')
          .where('pw.warehouseId = :warehouseId', {
            warehouseId: input.warehouseId,
          });
      } else {
        qb = this.productRepo.createQueryBuilder('product');
      }

      qb.leftJoin('product.category', 'category')
        .leftJoin('category.subfamily', 'subfamily')
        .leftJoin('subfamily.family', 'family');

      if (input.categoryId) {
        qb.andWhere('category.id = :categoryId', {
          categoryId: input.categoryId,
        });
      }
      if (input.familyId) {
        qb.andWhere('family.id = :familyId', { familyId: input.familyId });
      }
      this.applySupplierFilter(qb, input.supplierId);
      return qb;
    };

    const summaryRow = await buildBase()
      .select('COUNT(*)', 'totalProducts')
      .addSelect(`COALESCE(SUM(${stockExpr}), 0)`, 'totalStockQuantity')
      .addSelect(
        `COALESCE(SUM(${stockExpr} * product.averagePrice), 0)`,
        'totalStockValue',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN ${stockExpr} = 0 THEN 1 ELSE 0 END), 0)`,
        'outOfStockCount',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN ${stockExpr} < 0 THEN 1 ELSE 0 END), 0)`,
        'negativeStockCount',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN ${stockExpr} > 0 AND ${stockExpr} < product.minimumStock THEN 1 ELSE 0 END), 0)`,
        'lowStockCount',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN ${stockExpr} > 0 AND ${stockExpr} >= product.minimumStock THEN 1 ELSE 0 END), 0)`,
        'healthyCount',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN ${stockExpr} < product.minimumStock THEN 1 ELSE 0 END), 0)`,
        'belowMinimumCount',
      )
      .getRawOne();

    const summary = {
      totalProducts: toNumber(summaryRow?.totalProducts),
      totalStockQuantity: round2(toNumber(summaryRow?.totalStockQuantity)),
      totalStockValue: round2(toNumber(summaryRow?.totalStockValue)),
      outOfStockCount: toNumber(summaryRow?.outOfStockCount),
      lowStockCount: toNumber(summaryRow?.lowStockCount),
      negativeStockCount: toNumber(summaryRow?.negativeStockCount),
      healthyCount: toNumber(summaryRow?.healthyCount),
      belowMinimumCount: toNumber(summaryRow?.belowMinimumCount),
    };

    const fetchList = async (whereSql: string, orderSql: string) => {
      const rows = await buildBase()
        .leftJoin('product.unit', 'unit')
        .select('product.id', 'id')
        .addSelect('product.name', 'name')
        .addSelect('product.stock', 'productTotalStock')
        .addSelect(`${stockExpr}`, 'effectiveStock')
        .addSelect('product.minimumStock', 'minimumStock')
        .addSelect('product.averagePrice', 'averagePrice')
        .addSelect('unit.name', 'unitName')
        .addSelect('category.id', 'categoryId')
        .addSelect('category.name', 'categoryName')
        .addSelect('subfamily.name', 'subfamilyName')
        .addSelect('family.name', 'familyName')
        .andWhere(whereSql)
        .orderBy(orderSql, 'DESC')
        .addOrderBy('product.name', 'ASC')
        .limit(input.limit)
        .getRawMany();

      return rows.map((row) => {
        const effectiveStock = toNumber(row.effectiveStock);
        const minimumStock = toNumber(row.minimumStock);
        const averagePrice = toNumber(row.averagePrice);
        return {
          productId: toNumber(row.id),
          productName: row.name,
          categoryPath: buildCategoryPath(
            row.familyName,
            row.subfamilyName,
            row.categoryName,
          ),
          unit: row.unitName ?? null,
          stock: round2(effectiveStock),
          totalProductStock: round2(toNumber(row.productTotalStock)),
          minimumStock: round2(minimumStock),
          stockStatus: getProductStockStatus(effectiveStock, minimumStock),
          averagePrice: round2(averagePrice),
          stockValue: round2(effectiveStock * averagePrice),
        };
      });
    };

    const [outOfStock, lowStock, negativeStock] = await Promise.all([
      fetchList(`${stockExpr} = 0`, 'product.minimumStock'),
      fetchList(
        `${stockExpr} > 0 AND ${stockExpr} < product.minimumStock`,
        `product.minimumStock - ${stockExpr}`,
      ),
      fetchList(`${stockExpr} < 0`, 'product.stock'),
    ]);

    let groups: unknown[] | undefined;

    if (input.groupBy === 'category') {
      const rows = await buildBase()
        .select('category.id', 'categoryId')
        .addSelect('category.name', 'categoryName')
        .addSelect('COUNT(*)', 'totalProducts')
        .addSelect(`COALESCE(SUM(${stockExpr}), 0)`, 'totalStockQuantity')
        .addSelect(
          `COALESCE(SUM(${stockExpr} * product.averagePrice), 0)`,
          'totalStockValue',
        )
        .addSelect(
          `COALESCE(SUM(CASE WHEN ${stockExpr} = 0 THEN 1 ELSE 0 END), 0)`,
          'outOfStockCount',
        )
        .addSelect(
          `COALESCE(SUM(CASE WHEN ${stockExpr} > 0 AND ${stockExpr} < product.minimumStock THEN 1 ELSE 0 END), 0)`,
          'lowStockCount',
        )
        .addSelect(
          `COALESCE(SUM(CASE WHEN ${stockExpr} < 0 THEN 1 ELSE 0 END), 0)`,
          'negativeStockCount',
        )
        .groupBy('category.id')
        .addGroupBy('category.name')
        .orderBy('category.name', 'ASC')
        .getRawMany();

      groups = rows.map((row) => ({
        categoryId:
          row.categoryId === null || row.categoryId === undefined
            ? null
            : toNumber(row.categoryId),
        categoryName: row.categoryName ?? 'Uncategorized',
        totalProducts: toNumber(row.totalProducts),
        totalStockQuantity: round2(toNumber(row.totalStockQuantity)),
        totalStockValue: round2(toNumber(row.totalStockValue)),
        outOfStockCount: toNumber(row.outOfStockCount),
        lowStockCount: toNumber(row.lowStockCount),
        negativeStockCount: toNumber(row.negativeStockCount),
      }));
    } else if (input.groupBy === 'warehouse') {
      const qb = this.productWarehouseRepo
        .createQueryBuilder('pw')
        .innerJoin('pw.product', 'product')
        .innerJoin('pw.warehouse', 'warehouse')
        .leftJoin('product.category', 'category')
        .leftJoin('category.subfamily', 'subfamily')
        .leftJoin('subfamily.family', 'family');

      if (input.warehouseId) {
        qb.andWhere('pw.warehouseId = :warehouseId', {
          warehouseId: input.warehouseId,
        });
      }
      if (input.categoryId) {
        qb.andWhere('category.id = :categoryId', {
          categoryId: input.categoryId,
        });
      }
      if (input.familyId) {
        qb.andWhere('family.id = :familyId', { familyId: input.familyId });
      }
      this.applySupplierFilter(qb, input.supplierId);

      const rows = await qb
        .select('warehouse.id', 'warehouseId')
        .addSelect('warehouse.name', 'warehouseName')
        .addSelect('COUNT(*)', 'totalProducts')
        .addSelect('COALESCE(SUM(pw.stock), 0)', 'totalStockQuantity')
        .addSelect(
          'COALESCE(SUM(pw.stock * product.averagePrice), 0)',
          'totalStockValue',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN pw.stock = 0 THEN 1 ELSE 0 END), 0)',
          'outOfStockCount',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN pw.stock > 0 AND pw.stock < product.minimumStock THEN 1 ELSE 0 END), 0)',
          'lowStockCount',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN pw.stock < 0 THEN 1 ELSE 0 END), 0)',
          'negativeStockCount',
        )
        .groupBy('warehouse.id')
        .addGroupBy('warehouse.name')
        .orderBy('warehouse.name', 'ASC')
        .getRawMany();

      groups = rows.map((row) => ({
        warehouseId: toNumber(row.warehouseId),
        warehouseName: row.warehouseName,
        totalProducts: toNumber(row.totalProducts),
        totalStockQuantity: round2(toNumber(row.totalStockQuantity)),
        totalStockValue: round2(toNumber(row.totalStockValue)),
        outOfStockCount: toNumber(row.outOfStockCount),
        lowStockCount: toNumber(row.lowStockCount),
        negativeStockCount: toNumber(row.negativeStockCount),
      }));
    }

    return {
      scope: input.warehouseId
        ? { type: 'warehouse', warehouse: scopeWarehouse }
        : { type: 'total' },
      note: input.warehouseId
        ? 'Stock health is computed on the quantity held in the selected warehouse, compared with each product minimumStock.'
        : 'Stock health is computed on total product stock across all warehouses.',
      summary,
      ...(groups ? { groups } : {}),
      lists: {
        outOfStock: {
          total: summary.outOfStockCount,
          returned: outOfStock.length,
          items: outOfStock,
        },
        lowStock: {
          total: summary.lowStockCount,
          returned: lowStock.length,
          items: lowStock,
        },
        negativeStock: {
          total: summary.negativeStockCount,
          returned: negativeStock.length,
          items: negativeStock,
        },
      },
      listLimit: input.limit,
    };
  }

  async getStockMovements(input: GetStockMovementsInput) {
    const product = await this.productRepo.findOne({
      where: { id: input.productId },
    });
    if (!product) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Product with id ${input.productId} was not found.`,
        'Use search_products to find a valid product id.',
      );
    }

    if (input.warehouseId) {
      const warehouse = await this.warehouseRepo.findOne({
        where: { id: input.warehouseId },
      });
      if (!warehouse) {
        throw new AgentToolError(
          'NOT_FOUND',
          `Warehouse with id ${input.warehouseId} was not found.`,
          'Use list_reference_data with resource "warehouses" to find valid warehouse ids.',
        );
      }
    }

    if (input.dateFrom && input.dateTo && input.dateFrom > input.dateTo) {
      throw new AgentToolError(
        'INVALID_INPUT',
        'dateFrom must be earlier than or equal to dateTo.',
      );
    }

    const fetchLimit = Math.min(input.offset + input.limit, 500);
    const includePending = input.includePending;

    type Movement = {
      source: 'import' | 'export' | 'return';
      documentId: number;
      itemId: number;
      date: string | null;
      createdAt: string | null;
      confirmed: boolean;
      stockEffect: 'in' | 'out' | 'transfer' | 'pending' | 'unknown';
      quantity: number;
      unitPrice: number | null;
      value: number | null;
      warehouseId: number | null;
      warehouseName: string | null;
      fromWarehouseId: number | null;
      fromWarehouseName: string | null;
      toWarehouseId: number | null;
      toWarehouseName: string | null;
      exportType: string | null;
      party: string | null;
      reference: Record<string, unknown>;
      observation: string | null;
    };

    const importQb = this.dataSource
      .getRepository(Import)
      .createQueryBuilder('imp')
      .innerJoin('imp.importItems', 'item')
      .innerJoin('item.warehouseStocks', 'ws')
      .innerJoin('item.product', 'product')
      .leftJoin('ws.warehouse', 'wsWarehouse')
      .leftJoin('imp.supplier', 'supplier')
      .where('product.id = :productId', { productId: input.productId })
      .select('imp.id', 'documentId')
      .addSelect('imp.date', 'date')
      .addSelect('imp.createdAt', 'createdAt')
      .addSelect('imp.confirmed', 'confirmed')
      .addSelect('imp.bonDeCommande', 'bonDeCommande')
      .addSelect('imp.bonDeLivraison', 'bonDeLivraison')
      .addSelect('imp.observation', 'observation')
      .addSelect('item.id', 'itemId')
      .addSelect('item.unitPrice', 'unitPrice')
      .addSelect('ws.enteredStock', 'quantity')
      .addSelect('ws.warehouseId', 'warehouseId')
      .addSelect('wsWarehouse.name', 'warehouseName')
      .addSelect('supplier.name', 'party');

    if (!includePending) {
      importQb.andWhere('imp.confirmed = true');
    }
    if (input.warehouseId) {
      importQb.andWhere('ws.warehouseId = :warehouseId', {
        warehouseId: input.warehouseId,
      });
    }
    if (input.dateFrom) {
      importQb.andWhere('imp.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      importQb.andWhere('imp.date <= :dateTo', { dateTo: input.dateTo });
    }
    importQb
      .orderBy('imp.date', 'DESC')
      .addOrderBy('imp.id', 'DESC')
      .addOrderBy('item.id', 'ASC')
      .limit(fetchLimit);

    const transferExportQb = this.dataSource
      .getRepository(Export)
      .createQueryBuilder('exp')
      .innerJoin('exp.exportItems', 'item')
      .innerJoin('item.product', 'product')
      .leftJoin('exp.fromWarehouse', 'fromWh')
      .leftJoin('exp.warehouse', 'toWh')
      .where('product.id = :productId', { productId: input.productId })
      .andWhere('exp.exportType = :transferType', {
        transferType: ExportType.TO_WAREHOUSE,
      })
      .select('exp.id', 'documentId')
      .addSelect('exp.date', 'date')
      .addSelect('exp.createdAt', 'createdAt')
      .addSelect('exp.confirmed', 'confirmed')
      .addSelect('exp.exportType', 'exportType')
      .addSelect('exp.observation', 'observation')
      .addSelect('item.id', 'itemId')
      .addSelect('item.exitedStock', 'quantity')
      .addSelect('item.unitPrice', 'unitPrice')
      .addSelect('fromWh.id', 'fromWarehouseId')
      .addSelect('fromWh.name', 'fromWarehouseName')
      .addSelect('toWh.id', 'toWarehouseId')
      .addSelect('toWh.name', 'toWarehouseName');

    if (!includePending) {
      transferExportQb.andWhere('exp.confirmed = true');
    }
    if (input.warehouseId) {
      transferExportQb.andWhere(
        '(fromWh.id = :warehouseId OR toWh.id = :warehouseId)',
        { warehouseId: input.warehouseId },
      );
    }
    if (input.dateFrom) {
      transferExportQb.andWhere('exp.date >= :dateFrom', {
        dateFrom: input.dateFrom,
      });
    }
    if (input.dateTo) {
      transferExportQb.andWhere('exp.date <= :dateTo', {
        dateTo: input.dateTo,
      });
    }
    transferExportQb
      .orderBy('exp.date', 'DESC')
      .addOrderBy('exp.id', 'DESC')
      .addOrderBy('item.id', 'ASC')
      .limit(fetchLimit);

    const outboundExportQb = this.dataSource
      .getRepository(Export)
      .createQueryBuilder('exp')
      .innerJoin('exp.exportItems', 'item')
      .innerJoin('item.warehouseStocks', 'ws')
      .innerJoin('item.product', 'product')
      .leftJoin('ws.warehouse', 'wsWarehouse')
      .leftJoin('exp.constructionSite', 'site')
      .where('product.id = :productId', { productId: input.productId })
      .andWhere('exp.exportType != :transferType', {
        transferType: ExportType.TO_WAREHOUSE,
      })
      .select('exp.id', 'documentId')
      .addSelect('exp.date', 'date')
      .addSelect('exp.createdAt', 'createdAt')
      .addSelect('exp.confirmed', 'confirmed')
      .addSelect('exp.exportType', 'exportType')
      .addSelect('exp.observation', 'observation')
      .addSelect('exp.constructionSiteName', 'constructionSiteName')
      .addSelect('site.name', 'siteName')
      .addSelect('exp.clientName', 'clientName')
      .addSelect('exp.entrepriseName', 'entrepriseName')
      .addSelect('item.id', 'itemId')
      .addSelect('item.unitPrice', 'unitPrice')
      .addSelect('ws.exitedStock', 'quantity')
      .addSelect('ws.warehouseId', 'warehouseId')
      .addSelect('wsWarehouse.name', 'warehouseName');

    if (!includePending) {
      outboundExportQb.andWhere('exp.confirmed = true');
    }
    if (input.warehouseId) {
      outboundExportQb.andWhere('ws.warehouseId = :warehouseId', {
        warehouseId: input.warehouseId,
      });
    }
    if (input.dateFrom) {
      outboundExportQb.andWhere('exp.date >= :dateFrom', {
        dateFrom: input.dateFrom,
      });
    }
    if (input.dateTo) {
      outboundExportQb.andWhere('exp.date <= :dateTo', {
        dateTo: input.dateTo,
      });
    }
    outboundExportQb
      .orderBy('exp.date', 'DESC')
      .addOrderBy('exp.id', 'DESC')
      .addOrderBy('item.id', 'ASC')
      .limit(fetchLimit);

    const returnQb = this.dataSource
      .getRepository(Return)
      .createQueryBuilder('ret')
      .innerJoin('ret.returnItems', 'item')
      .innerJoin('item.product', 'product')
      .leftJoin('ret.constructionSite', 'site')
      .where('product.id = :productId', { productId: input.productId })
      .select('ret.id', 'documentId')
      .addSelect('ret.date', 'date')
      .addSelect('ret.createdAt', 'createdAt')
      .addSelect('ret.confirmed', 'confirmed')
      .addSelect('ret.observation', 'observation')
      .addSelect('ret.constructionSiteName', 'constructionSiteName')
      .addSelect('site.name', 'siteName')
      .addSelect('ret.bonRetour', 'bonRetour')
      .addSelect('item.id', 'itemId')
      .addSelect('item.returnedStock', 'quantity')
      .addSelect('item.reason', 'reason');

    if (!includePending) {
      returnQb.andWhere('ret.confirmed = true');
    }
    if (input.dateFrom) {
      returnQb.andWhere('ret.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      returnQb.andWhere('ret.date <= :dateTo', { dateTo: input.dateTo });
    }
    returnQb
      .orderBy('ret.date', 'DESC')
      .addOrderBy('ret.id', 'DESC')
      .addOrderBy('item.id', 'ASC')
      .limit(fetchLimit);

    const [importRows, transferRows, outboundRows, returnRows] =
      await Promise.all([
        importQb.getRawMany(),
        transferExportQb.getRawMany(),
        outboundExportQb.getRawMany(),
        input.warehouseId ? Promise.resolve([]) : returnQb.getRawMany(),
      ]);

    const movements: Movement[] = [];

    for (const row of importRows) {
      const confirmed = toNumber(row.confirmed) === 1;
      const quantity = toNumber(row.quantity);
      const unitPrice = toNumber(row.unitPrice);
      movements.push({
        source: 'import',
        documentId: toNumber(row.documentId),
        itemId: toNumber(row.itemId),
        date: toDateOnly(row.date),
        createdAt: toIsoDateTime(row.createdAt),
        confirmed,
        stockEffect: confirmed ? 'in' : 'pending',
        quantity: round2(quantity),
        unitPrice: round2(unitPrice),
        value: round2(quantity * unitPrice),
        warehouseId: toNumber(row.warehouseId),
        warehouseName: row.warehouseName ?? null,
        fromWarehouseId: null,
        fromWarehouseName: null,
        toWarehouseId: null,
        toWarehouseName: null,
        exportType: null,
        party: row.party ?? null,
        reference: {
          bonDeCommande: row.bonDeCommande ?? null,
          bonDeLivraison: row.bonDeLivraison ?? null,
        },
        observation: row.observation ?? null,
      });
    }

    for (const row of transferRows) {
      const confirmed = toNumber(row.confirmed) === 1;
      const quantity = toNumber(row.quantity);
      const unitPrice = toNumber(row.unitPrice);
      movements.push({
        source: 'export',
        documentId: toNumber(row.documentId),
        itemId: toNumber(row.itemId),
        date: toDateOnly(row.date),
        createdAt: toIsoDateTime(row.createdAt),
        confirmed,
        stockEffect: confirmed ? 'transfer' : 'pending',
        quantity: round2(quantity),
        unitPrice: round2(unitPrice),
        value: round2(quantity * unitPrice),
        warehouseId: null,
        warehouseName: null,
        fromWarehouseId:
          row.fromWarehouseId === null || row.fromWarehouseId === undefined
            ? null
            : toNumber(row.fromWarehouseId),
        fromWarehouseName: row.fromWarehouseName ?? null,
        toWarehouseId:
          row.toWarehouseId === null || row.toWarehouseId === undefined
            ? null
            : toNumber(row.toWarehouseId),
        toWarehouseName: row.toWarehouseName ?? null,
        exportType: row.exportType ?? null,
        party: null,
        reference: {},
        observation: row.observation ?? null,
      });
    }

    for (const row of outboundRows) {
      const confirmed = toNumber(row.confirmed) === 1;
      const quantity = toNumber(row.quantity);
      const unitPrice = toNumber(row.unitPrice);
      const party =
        row.constructionSiteName ??
        row.siteName ??
        row.clientName ??
        row.entrepriseName ??
        null;
      movements.push({
        source: 'export',
        documentId: toNumber(row.documentId),
        itemId: toNumber(row.itemId),
        date: toDateOnly(row.date),
        createdAt: toIsoDateTime(row.createdAt),
        confirmed,
        stockEffect: confirmed ? 'out' : 'pending',
        quantity: round2(quantity),
        unitPrice: round2(unitPrice),
        value: round2(quantity * unitPrice),
        warehouseId: toNumber(row.warehouseId),
        warehouseName: row.warehouseName ?? null,
        fromWarehouseId: null,
        fromWarehouseName: null,
        toWarehouseId: null,
        toWarehouseName: null,
        exportType: row.exportType ?? null,
        party,
        reference: {
          clientName: row.clientName ?? null,
          entrepriseName: row.entrepriseName ?? null,
          constructionSiteName:
            row.constructionSiteName ?? row.siteName ?? null,
        },
        observation: row.observation ?? null,
      });
    }

    for (const row of returnRows) {
      const confirmed = toNumber(row.confirmed) === 1;
      const quantity = toNumber(row.quantity);
      movements.push({
        source: 'return',
        documentId: toNumber(row.documentId),
        itemId: toNumber(row.itemId),
        date: toDateOnly(row.date),
        createdAt: toIsoDateTime(row.createdAt),
        confirmed,
        stockEffect: confirmed ? 'unknown' : 'pending',
        quantity: round2(quantity),
        unitPrice: null,
        value: null,
        warehouseId: null,
        warehouseName: null,
        fromWarehouseId: null,
        fromWarehouseName: null,
        toWarehouseId: null,
        toWarehouseName: null,
        exportType: null,
        party: row.constructionSiteName ?? row.siteName ?? null,
        reference: {
          bonRetour: row.bonRetour ?? null,
          reason: row.reason ?? null,
        },
        observation: row.observation ?? null,
      });
    }

    movements.sort((a, b) => {
      const dateCompare = (b.date ?? '').localeCompare(a.date ?? '');
      if (dateCompare !== 0) {
        return dateCompare;
      }
      const createdCompare = (b.createdAt ?? '').localeCompare(
        a.createdAt ?? '',
      );
      if (createdCompare !== 0) {
        return createdCompare;
      }
      if (b.documentId !== a.documentId) {
        return b.documentId - a.documentId;
      }
      return a.itemId - b.itemId;
    });

    const page = movements.slice(input.offset, input.offset + input.limit);
    const notes = [
      'Imports are inbound movements; non-transfer exports are outbound movements; to-warehouse exports are transfers between warehouses.',
      'Pending documents are included only when includePending is true and have no stock effect yet.',
    ];
    if (input.warehouseId) {
      notes.push(
        'Returns are excluded when filtering by warehouse because return items do not store a warehouse.',
      );
    } else {
      notes.push(
        'Returns have no warehouse attribution, and their restock decision is not persisted: a confirmed return may or may not have increased stock. Treat its stock effect as uncertain.',
      );
    }

    return {
      product: {
        id: product.id,
        name: product.name,
      },
      filters: {
        warehouseId: input.warehouseId ?? null,
        dateFrom: input.dateFrom ?? null,
        dateTo: input.dateTo ?? null,
        includePending,
      },
      note: notes.join(' '),
      returned: page.length,
      limit: input.limit,
      offset: input.offset,
      mayHaveMore:
        page.length === input.limit &&
        (importRows.length === fetchLimit ||
          transferRows.length === fetchLimit ||
          outboundRows.length === fetchLimit ||
          returnRows.length === fetchLimit),
      items: page,
    };
  }
}
