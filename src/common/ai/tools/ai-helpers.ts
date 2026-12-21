export type ProductStockStatus =
  | 'negative'
  | 'out_of_stock'
  | 'low'
  | 'healthy';

export function toNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toDateOnly(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  const text = String(value);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

export function toIsoDateTime(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
}

export function truncateText(value: unknown, maxLength = 300): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const text = String(value).trim();
  if (!text) {
    return null;
  }
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

export function getProductStockStatus(
  stock: number,
  minimumStock: number,
): ProductStockStatus {
  if (stock < 0) {
    return 'negative';
  }
  if (stock === 0) {
    return 'out_of_stock';
  }
  if (stock < minimumStock) {
    return 'low';
  }
  return 'healthy';
}

export function buildCategoryPath(
  familyName: unknown,
  subfamilyName: unknown,
  categoryName: unknown,
): string | null {
  const parts = [familyName, subfamilyName, categoryName]
    .filter((part) => part !== null && part !== undefined && part !== '')
    .map((part) => String(part));
  return parts.length > 0 ? parts.join(' > ') : null;
}

export function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  return Number(value) === 1;
}
