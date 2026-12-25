import { ExportType } from '../../../import-export-module/entities/export.entity';
import { StockChangeSource } from '../../../product-module/entities/stock-change.entity';
import { NotificationType } from '../../../notifications-module/enums/notification-type.enum';
import type {
  ProductSortField,
  StockStatusFilter,
} from './inventory-query.service';

/**
 * Every backend entity that the SmartStock agent may read. Account-related
 * entities (accounts, roles, permissions, password resets) and agent-related
 * entities (conversations, messages, skills, AI documents, agent settings)
 * are intentionally absent.
 */
export const RECORD_ENTITIES = [
  'products',
  'stock_changes',
  'warehouses',
  'families',
  'subfamilies',
  'categories',
  'units',
  'tva',
  'suppliers',
  'manufacturers',
  'imports',
  'exports',
  'product_requests',
  'returns',
  'purchase_requests',
  'construction_sites',
  'tasks',
  'events',
  'notifications',
] as const;

export type RecordEntity = (typeof RECORD_ENTITIES)[number];

export const DOCUMENT_ENTITY_TYPES = [
  'imports',
  'exports',
  'product_requests',
  'returns',
  'purchase_requests',
] as const;

export type DocumentEntityType = (typeof DOCUMENT_ENTITY_TYPES)[number];

export const DOCUMENT_TYPES = [
  'bonDeCommande',
  'bonDeLivraison',
  'ficheExpedition',
  'bonRetour',
  'demandeAchat',
] as const;

export type BusinessDocumentType = (typeof DOCUMENT_TYPES)[number];

export type StoredDocumentType = BusinessDocumentType | 'attachment';

export interface ListRecordsInput {
  entity: RecordEntity;
  search?: string;
  categoryId?: number;
  subfamilyId?: number;
  familyId?: number;
  confirmed?: boolean;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  overdue?: boolean;
  upcoming?: boolean;
  source?: StockChangeSource;
  type?: NotificationType;
  exportType?: ExportType;
  productId?: number;
  supplierId?: number;
  manufacturerId?: number;
  warehouseId?: number;
  constructionSiteId?: number;
  stockStatus?: StockStatusFilter;
  minStock?: number;
  maxStock?: number;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: ProductSortField;
  sortOrder?: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface ListRecordsResult {
  entity: RecordEntity;
  total: number;
  returned: number;
  hasMore: boolean;
  limit: number;
  offset: number;
  note?: string;
  items: unknown[];
}

export interface GetRecordInput {
  entity: RecordEntity;
  id: number;
}
