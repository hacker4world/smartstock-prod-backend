import { Injectable } from '@nestjs/common';
import { FieldQueryService } from './field-query.service';
import { InventoryQueryService } from './inventory-query.service';
import { OperationsQueryService } from './operations-query.service';
import { ReferenceQueryService } from './reference-query.service';
import type {
  GetRecordInput,
  ListRecordsInput,
  ListRecordsResult,
  RecordEntity,
} from './query.types';
import { AgentToolError } from '../tools/ai-tool.types';

const PRODUCT_ENTITIES = new Set<RecordEntity>(['products']);
const REFERENCE_ENTITIES = new Set<RecordEntity>([
  'warehouses',
  'families',
  'subfamilies',
  'categories',
  'units',
  'tva',
  'suppliers',
  'manufacturers',
  'stock_changes',
]);
const OPERATION_ENTITIES = new Set<RecordEntity>([
  'imports',
  'exports',
  'product_requests',
  'returns',
  'purchase_requests',
]);
const FIELD_ENTITIES = new Set<RecordEntity>([
  'construction_sites',
  'tasks',
  'events',
  'notifications',
]);

const ALL_RECORD_ENTITIES = new Set<RecordEntity>([
  ...PRODUCT_ENTITIES,
  ...REFERENCE_ENTITIES,
  ...OPERATION_ENTITIES,
  ...FIELD_ENTITIES,
]);

/**
 * Single read-only gateway over every SmartStock record entity exposed to the
 * AI agent. Products are handled by the inventory queries; master data,
 * business documents, field operations and platform activity delegate to the
 * dedicated query services. Account and AI-agent entities are not reachable.
 */
@Injectable()
export class RecordsQueryService {
  constructor(
    private readonly inventory: InventoryQueryService,
    private readonly reference: ReferenceQueryService,
    private readonly operations: OperationsQueryService,
    private readonly field: FieldQueryService,
  ) {}

  async list(input: ListRecordsInput): Promise<ListRecordsResult> {
    if (!ALL_RECORD_ENTITIES.has(input.entity)) {
      throw new AgentToolError(
        'INVALID_INPUT',
        `Entity "${input.entity}" is not available to the AI agent.`,
      );
    }

    if (PRODUCT_ENTITIES.has(input.entity)) {
      const products = await this.inventory.searchProducts({
        search: input.search,
        categoryId: input.categoryId,
        subfamilyId: input.subfamilyId,
        familyId: input.familyId,
        warehouseId: input.warehouseId,
        supplierId: input.supplierId,
        manufacturerId: input.manufacturerId,
        stockStatus: input.stockStatus,
        minStock: input.minStock,
        maxStock: input.maxStock,
        minPrice: input.minPrice,
        maxPrice: input.maxPrice,
        sortBy: input.sortBy ?? 'name',
        sortOrder: input.sortOrder ?? 'asc',
        limit: input.limit,
        offset: input.offset,
      });
      return {
        entity: 'products',
        total: products.total,
        returned: products.returned,
        hasMore: products.hasMore,
        limit: products.limit,
        offset: products.offset,
        note: products.note,
        items: products.items,
      };
    }

    if (REFERENCE_ENTITIES.has(input.entity)) {
      return this.reference.list(input);
    }
    if (OPERATION_ENTITIES.has(input.entity)) {
      return this.operations.list(input);
    }
    return this.field.list(input);
  }

  async get(input: GetRecordInput): Promise<unknown> {
    if (!ALL_RECORD_ENTITIES.has(input.entity)) {
      throw new AgentToolError(
        'INVALID_INPUT',
        `Entity "${input.entity}" is not available to the AI agent.`,
      );
    }

    if (PRODUCT_ENTITIES.has(input.entity)) {
      return this.inventory.getProduct({ productId: input.id });
    }
    if (REFERENCE_ENTITIES.has(input.entity)) {
      return this.reference.get(input.entity, input.id);
    }
    if (OPERATION_ENTITIES.has(input.entity)) {
      return this.operations.get(input.entity, input.id);
    }
    return this.field.get(input.entity, input.id);
  }
}
