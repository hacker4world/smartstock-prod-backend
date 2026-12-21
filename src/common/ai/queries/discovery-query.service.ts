import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Product } from '../../../product-module/entities/product.entity';
import { Warehouse } from '../../../configuration-module/entities/warehouse.entity';
import { Unit } from '../../../configuration-module/entities/unit.entity';
import { Tva } from '../../../tva-module/entities/tva.entity';
import { Category } from '../../../classification-module/entities/category.entity';
import { Subfamily } from '../../../classification-module/entities/subfamily.entity';
import { Family } from '../../../classification-module/entities/family.entity';
import { Supplier } from '../../../supplier-manufacturer-module/entities/supplier.entity';
import { Manufacturer } from '../../../supplier-manufacturer-module/entities/manufacturer.entity';
import { Import } from '../../../import-export-module/entities/import.entity';
import { Export } from '../../../import-export-module/entities/export.entity';
import { ProductRequest } from '../../../request-return-module/entities/request.entity';
import { Return } from '../../../request-return-module/entities/return.entity';
import { PurchaseRequest } from '../../../purchase-request-module/entities/purchase-request.entity';
import { ConstructionSite } from '../../../construction-site-module/entities/construction-site.entity';
import { Task } from '../../../construction-site-module/entities/task.entity';
import { CustomEvent } from '../../../events-module/entity/event.entity';
import { Notification } from '../../../notifications-module/entities/notification.entity';
import {
  getProductStockStatus,
  round2,
  toDateOnly,
  toIsoDateTime,
  toNumber,
  truncateText,
} from '../tools/ai-helpers';

export type ReferenceResource =
  | 'warehouses'
  | 'families'
  | 'subfamilies'
  | 'categories'
  | 'units'
  | 'tva'
  | 'suppliers'
  | 'manufacturers'
  | 'construction_sites';

export interface ListReferenceInput {
  resource: ReferenceResource;
  search?: string;
  limit: number;
}

@Injectable()
export class DiscoveryQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async getOverview() {
    const today = new Date().toISOString().slice(0, 10);

    const productRepo = this.dataSource.getRepository(Product);
    const warehouseRepo = this.dataSource.getRepository(Warehouse);
    const importRepo = this.dataSource.getRepository(Import);
    const exportRepo = this.dataSource.getRepository(Export);
    const requestRepo = this.dataSource.getRepository(ProductRequest);
    const returnRepo = this.dataSource.getRepository(Return);
    const purchaseRepo = this.dataSource.getRepository(PurchaseRequest);
    const siteRepo = this.dataSource.getRepository(ConstructionSite);
    const taskRepo = this.dataSource.getRepository(Task);
    const eventRepo = this.dataSource.getRepository(CustomEvent);
    const notificationRepo = this.dataSource.getRepository(Notification);

    const [
      productAgg,
      warehouseCount,
      pendingImportAgg,
      pendingExportAgg,
      pendingRequestCount,
      pendingReturnCount,
      pendingPurchaseCount,
      siteStatusRows,
      taskAgg,
      taskStatusRows,
      eventAgg,
      upcomingEventRows,
      notificationAgg,
      latestNotificationRows,
      topLowStockRows,
    ] = await Promise.all([
      productRepo
        .createQueryBuilder('product')
        .select('COUNT(*)', 'total')
        .addSelect('COALESCE(SUM(product.stock), 0)', 'totalStockQuantity')
        .addSelect(
          'COALESCE(SUM(product.stock * product.averagePrice), 0)',
          'totalStockValue',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN product.stock = 0 THEN 1 ELSE 0 END), 0)',
          'outOfStockCount',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN product.stock < 0 THEN 1 ELSE 0 END), 0)',
          'negativeStockCount',
        )
        .addSelect(
          'COALESCE(SUM(CASE WHEN product.stock > 0 AND product.stock < product.minimumStock THEN 1 ELSE 0 END), 0)',
          'lowStockCount',
        )
        .getRawOne(),
      warehouseRepo.count(),
      importRepo
        .createQueryBuilder('imp')
        .leftJoin('imp.importItems', 'item')
        .leftJoin('item.warehouseStocks', 'ws')
        .where('imp.confirmed = :confirmed', { confirmed: false })
        .select('COUNT(DISTINCT imp.id)', 'count')
        .addSelect(
          'COALESCE(SUM(ws.enteredStock * item.unitPrice), 0)',
          'totalValue',
        )
        .getRawOne(),
      exportRepo
        .createQueryBuilder('exp')
        .leftJoin('exp.exportItems', 'item')
        .leftJoin('item.warehouseStocks', 'ws')
        .where('exp.confirmed = :confirmed', { confirmed: false })
        .select('COUNT(DISTINCT exp.id)', 'count')
        .addSelect(
          "COALESCE(SUM(CASE WHEN exp.exportType = 'to-warehouse' THEN COALESCE(item.exitedStock, 0) * COALESCE(item.unitPrice, 0) ELSE COALESCE(ws.exitedStock, 0) * COALESCE(item.unitPrice, 0) END), 0)",
          'totalValue',
        )
        .getRawOne(),
      requestRepo.count({ where: { confirmed: false } }),
      returnRepo.count({ where: { confirmed: false } }),
      purchaseRepo.count({ where: { confirmed: false } }),
      siteRepo
        .createQueryBuilder('site')
        .select('site.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .groupBy('site.status')
        .getRawMany(),
      taskRepo
        .createQueryBuilder('task')
        .select('COUNT(*)', 'total')
        .addSelect(
          `COALESCE(SUM(CASE WHEN task.deadline < :today AND task.status != 'completed' THEN 1 ELSE 0 END), 0)`,
          'overdue',
        )
        .setParameter('today', today)
        .getRawOne(),
      taskRepo
        .createQueryBuilder('task')
        .select('task.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .groupBy('task.status')
        .getRawMany(),
      eventRepo
        .createQueryBuilder('event')
        .select('COUNT(*)', 'total')
        .addSelect(
          'COALESCE(SUM(CASE WHEN event.date >= :today THEN 1 ELSE 0 END), 0)',
          'upcoming',
        )
        .setParameter('today', today)
        .getRawOne(),
      eventRepo
        .createQueryBuilder('event')
        .where('event.date >= :today', { today })
        .select('event.id', 'id')
        .addSelect('event.name', 'name')
        .addSelect('event.date', 'date')
        .orderBy('event.date', 'ASC')
        .addOrderBy('event.id', 'ASC')
        .limit(5)
        .getRawMany(),
      notificationRepo
        .createQueryBuilder('notification')
        .select('COUNT(*)', 'total')
        .getRawOne(),
      notificationRepo
        .createQueryBuilder('notification')
        .select('notification.id', 'id')
        .addSelect('notification.type', 'type')
        .addSelect('notification.message', 'message')
        .addSelect('notification.date', 'date')
        .orderBy('notification.date', 'DESC')
        .addOrderBy('notification.id', 'DESC')
        .limit(5)
        .getRawMany(),
      productRepo
        .createQueryBuilder('product')
        .leftJoin('product.unit', 'unit')
        .where('product.stock < product.minimumStock')
        .select('product.id', 'id')
        .addSelect('product.name', 'name')
        .addSelect('product.stock', 'stock')
        .addSelect('product.minimumStock', 'minimumStock')
        .addSelect('unit.name', 'unitName')
        .orderBy('product.stock - product.minimumStock', 'ASC')
        .addOrderBy('product.id', 'ASC')
        .limit(5)
        .getRawMany(),
    ]);

    const totalProducts = toNumber(productAgg?.total);
    const outOfStockCount = toNumber(productAgg?.outOfStockCount);
    const negativeStockCount = toNumber(productAgg?.negativeStockCount);
    const lowStockCount = toNumber(productAgg?.lowStockCount);
    const healthyCount = Math.max(
      0,
      totalProducts - outOfStockCount - negativeStockCount - lowStockCount,
    );

    const siteByStatus: Record<string, number> = {
      not_started: 0,
      in_progress: 0,
      completed: 0,
    };
    for (const row of siteStatusRows) {
      siteByStatus[String(row.status)] = toNumber(row.count);
    }

    const taskByStatus: Record<string, number> = {
      pending: 0,
      in_progress: 0,
      completed: 0,
    };
    for (const row of taskStatusRows) {
      taskByStatus[String(row.status)] = toNumber(row.count);
    }

    return {
      referenceDate: today,
      inventory: {
        totalProducts,
        outOfStockCount,
        lowStockCount,
        negativeStockCount,
        healthyCount,
        totalStockQuantity: round2(toNumber(productAgg?.totalStockQuantity)),
        totalStockValue: round2(toNumber(productAgg?.totalStockValue)),
      },
      warehouses: { total: warehouseCount },
      pendingDocuments: {
        imports: {
          count: toNumber(pendingImportAgg?.count),
          totalValue: round2(toNumber(pendingImportAgg?.totalValue)),
        },
        exports: {
          count: toNumber(pendingExportAgg?.count),
          totalValue: round2(toNumber(pendingExportAgg?.totalValue)),
        },
        productRequests: { count: pendingRequestCount },
        returns: { count: pendingReturnCount },
        purchaseRequests: { count: pendingPurchaseCount },
      },
      sites: {
        total: Object.values(siteByStatus).reduce((a, b) => a + b, 0),
        byStatus: siteByStatus,
      },
      tasks: {
        total: toNumber(taskAgg?.total),
        overdue: toNumber(taskAgg?.overdue),
        byStatus: taskByStatus,
      },
      events: {
        total: toNumber(eventAgg?.total),
        upcoming: toNumber(eventAgg?.upcoming),
        nextUpcoming: upcomingEventRows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
          date: toDateOnly(row.date),
        })),
      },
      notifications: {
        total: toNumber(notificationAgg?.total),
        latest: latestNotificationRows.map((row) => ({
          id: toNumber(row.id),
          type: row.type,
          message: truncateText(row.message, 160),
          date: toIsoDateTime(row.date),
        })),
      },
      topLowStock: topLowStockRows.map((row) => {
        const stock = toNumber(row.stock);
        const minimumStock = toNumber(row.minimumStock);
        return {
          id: toNumber(row.id),
          name: row.name,
          unit: row.unitName ?? null,
          stock: round2(stock),
          minimumStock: round2(minimumStock),
          shortage: round2(Math.max(0, minimumStock - stock)),
          stockStatus: getProductStockStatus(stock, minimumStock),
        };
      }),
    };
  }

  async listReferenceData(input: ListReferenceInput) {
    const search = input.search?.trim().toLowerCase();
    const searchParam = search ? `%${search}%` : undefined;
    const limit = input.limit;

    let items: unknown[] = [];
    let total = 0;

    switch (input.resource) {
      case 'warehouses': {
        const repo = this.dataSource.getRepository(Warehouse);
        const qb = repo.createQueryBuilder('warehouse');
        if (searchParam) {
          qb.where(
            "LOWER(warehouse.name) LIKE :search OR LOWER(COALESCE(warehouse.address, '')) LIKE :search",
            { search: searchParam },
          );
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('warehouse.id', 'id')
          .addSelect('warehouse.name', 'name')
          .addSelect('warehouse.address', 'address')
          .addSelect('warehouse.locationType', 'locationType')
          .addSelect('warehouse.lat', 'lat')
          .addSelect('warehouse.long', 'long')
          .orderBy('warehouse.name', 'ASC')
          .addOrderBy('warehouse.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
          address: row.address ?? null,
          locationType: row.locationType ?? null,
          lat:
            row.lat === null || row.lat === undefined
              ? null
              : toNumber(row.lat),
          long:
            row.long === null || row.long === undefined
              ? null
              : toNumber(row.long),
        }));
        break;
      }
      case 'families': {
        const repo = this.dataSource.getRepository(Family);
        const qb = repo.createQueryBuilder('family');
        if (searchParam) {
          qb.where('LOWER(family.name) LIKE :search', { search: searchParam });
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('family.id', 'id')
          .addSelect('family.name', 'name')
          .orderBy('family.name', 'ASC')
          .addOrderBy('family.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
        }));
        break;
      }
      case 'subfamilies': {
        const repo = this.dataSource.getRepository(Subfamily);
        const qb = repo
          .createQueryBuilder('subfamily')
          .leftJoin('subfamily.family', 'family');
        if (searchParam) {
          qb.where(
            "LOWER(subfamily.name) LIKE :search OR LOWER(COALESCE(family.name, '')) LIKE :search",
            { search: searchParam },
          );
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('subfamily.id', 'id')
          .addSelect('subfamily.name', 'name')
          .addSelect('family.id', 'familyId')
          .addSelect('family.name', 'familyName')
          .orderBy('subfamily.name', 'ASC')
          .addOrderBy('subfamily.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
          family:
            row.familyId !== null && row.familyId !== undefined
              ? { id: toNumber(row.familyId), name: row.familyName }
              : null,
        }));
        break;
      }
      case 'categories': {
        const repo = this.dataSource.getRepository(Category);
        const qb = repo
          .createQueryBuilder('category')
          .leftJoin('category.subfamily', 'subfamily')
          .leftJoin('subfamily.family', 'family');
        if (searchParam) {
          qb.where(
            "LOWER(category.name) LIKE :search OR LOWER(COALESCE(subfamily.name, '')) LIKE :search OR LOWER(COALESCE(family.name, '')) LIKE :search",
            { search: searchParam },
          );
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('category.id', 'id')
          .addSelect('category.name', 'name')
          .addSelect('subfamily.id', 'subfamilyId')
          .addSelect('subfamily.name', 'subfamilyName')
          .addSelect('family.id', 'familyId')
          .addSelect('family.name', 'familyName')
          .orderBy('category.name', 'ASC')
          .addOrderBy('category.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
          subfamily:
            row.subfamilyId !== null && row.subfamilyId !== undefined
              ? { id: toNumber(row.subfamilyId), name: row.subfamilyName }
              : null,
          family:
            row.familyId !== null && row.familyId !== undefined
              ? { id: toNumber(row.familyId), name: row.familyName }
              : null,
        }));
        break;
      }
      case 'units': {
        const repo = this.dataSource.getRepository(Unit);
        const qb = repo.createQueryBuilder('unit');
        if (searchParam) {
          qb.where('LOWER(unit.name) LIKE :search', { search: searchParam });
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('unit.id', 'id')
          .addSelect('unit.name', 'name')
          .orderBy('unit.name', 'ASC')
          .addOrderBy('unit.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
        }));
        break;
      }
      case 'tva': {
        const repo = this.dataSource.getRepository(Tva);
        const qb = repo.createQueryBuilder('tva');
        if (searchParam) {
          qb.where('CAST(tva.amount AS CHAR) LIKE :search', {
            search: searchParam,
          });
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('tva.id', 'id')
          .addSelect('tva.amount', 'amount')
          .orderBy('tva.amount', 'ASC')
          .addOrderBy('tva.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          amount: round2(toNumber(row.amount)),
        }));
        break;
      }
      case 'suppliers': {
        const repo = this.dataSource.getRepository(Supplier);
        const qb = repo.createQueryBuilder('supplier');
        if (searchParam) {
          qb.where(
            'LOWER(supplier.name) LIKE :search OR LOWER(supplier.contact) LIKE :search',
            { search: searchParam },
          );
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('supplier.id', 'id')
          .addSelect('supplier.name', 'name')
          .addSelect('supplier.contact', 'contact')
          .addSelect('supplier.address', 'address')
          .orderBy('supplier.name', 'ASC')
          .addOrderBy('supplier.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
          contact: row.contact ?? null,
          address: row.address ?? null,
        }));
        break;
      }
      case 'manufacturers': {
        const repo = this.dataSource.getRepository(Manufacturer);
        const qb = repo.createQueryBuilder('manufacturer');
        if (searchParam) {
          qb.where(
            "LOWER(manufacturer.name) LIKE :search OR LOWER(COALESCE(manufacturer.contact, '')) LIKE :search",
            { search: searchParam },
          );
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('manufacturer.id', 'id')
          .addSelect('manufacturer.name', 'name')
          .addSelect('manufacturer.contact', 'contact')
          .addSelect('manufacturer.address', 'address')
          .orderBy('manufacturer.name', 'ASC')
          .addOrderBy('manufacturer.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
          contact: row.contact ?? null,
          address: row.address ?? null,
        }));
        break;
      }
      case 'construction_sites': {
        const repo = this.dataSource.getRepository(ConstructionSite);
        const qb = repo.createQueryBuilder('site');
        if (searchParam) {
          qb.where(
            'LOWER(site.name) LIKE :search OR LOWER(site.address) LIKE :search',
            { search: searchParam },
          );
        }
        total = await qb.clone().getCount();
        const rows = await qb
          .select('site.id', 'id')
          .addSelect('site.name', 'name')
          .addSelect('site.address', 'address')
          .addSelect('site.status', 'status')
          .orderBy('site.name', 'ASC')
          .addOrderBy('site.id', 'ASC')
          .limit(limit)
          .getRawMany();
        items = rows.map((row) => ({
          id: toNumber(row.id),
          name: row.name,
          address: row.address ?? null,
          status: row.status ?? null,
        }));
        break;
      }
    }

    return {
      resource: input.resource,
      total,
      returned: items.length,
      truncated: total > items.length,
      items,
    };
  }
}
