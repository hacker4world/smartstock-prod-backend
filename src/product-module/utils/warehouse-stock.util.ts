import { Product } from '../entities/product.entity';
import { ProductWarehouse } from '../entities/product-warehouse.entity';

function sortedStocks(product: Product): ProductWarehouse[] {
  return [...(product.warehouseStocks ?? [])].sort(
    (a, b) => Number(a.warehouseId) - Number(b.warehouseId),
  );
}

function sumStocks(stocks: ProductWarehouse[]): number {
  return stocks.reduce((total, item) => total + Number(item.stock), 0);
}

/**
 * Adds `amount` to the first (or preferred) warehouse association and keeps
 * `product.stock` equal to the sum of every warehouse stock.
 *
 * Products loaded without any association fall back to updating only the
 * accumulated `product.stock` column.
 */
export function addProductStock(
  product: Product,
  amount: number,
  preferredWarehouseId?: number,
): void {
  const stocks = sortedStocks(product);
  const target =
    (preferredWarehouseId !== undefined
      ? stocks.find((item) => Number(item.warehouseId) === preferredWarehouseId)
      : undefined) ?? stocks[0];

  if (target) {
    target.stock = Number(target.stock) + Number(amount);
    product.stock = sumStocks(stocks);
  } else {
    product.stock = Number(product.stock) + Number(amount);
  }
}

/**
 * Removes `amount` from the product, deducting from its warehouse
 * associations (in warehouse id order) and recomputing the accumulated
 * `product.stock` column. Falls back to the scalar column when no warehouse
 * association exists.
 */
export function deductProductStock(
  product: Product,
  amount: number,
): void {
  const stocks = sortedStocks(product);

  if (stocks.length === 0) {
    product.stock = Number(product.stock) - Number(amount);
    return;
  }

  let remaining = Number(amount);
  for (const item of stocks) {
    if (remaining <= 0) break;
    const available = Number(item.stock);
    const deducted = Math.min(available, remaining);
    item.stock = available - deducted;
    remaining -= deducted;
  }

  product.stock = sumStocks(stocks);
}
