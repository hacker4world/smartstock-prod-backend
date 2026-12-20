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
 * Total stock available for a product across all of its linked warehouses.
 * Falls back to the accumulated `product.stock` column when the product has
 * no warehouse association loaded.
 */
export function getAvailableProductStock(product: Product): number {
  const stocks = product.warehouseStocks ?? [];
  return stocks.length > 0 ? sumStocks(stocks) : Number(product.stock);
}

/**
 * Returns the stock held by the product in `warehouseId`, or `null` when the
 * product is not linked to that warehouse.
 */
export function getWarehouseStock(
  product: Product,
  warehouseId: number,
): number | null {
  const stock = (product.warehouseStocks ?? []).find(
    (item) => Number(item.warehouseId) === Number(warehouseId),
  );
  return stock ? Number(stock.stock) : null;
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

/**
 * Removes `amount` from a single warehouse association of the product and
 * recomputes the accumulated `product.stock` column.
 * Returns `false` when the warehouse is not linked to the product or does
 * not hold enough stock.
 */
export function deductProductStockFromWarehouse(
  product: Product,
  warehouseId: number,
  amount: number,
): boolean {
  const stocks = sortedStocks(product);
  const target = stocks.find(
    (item) => Number(item.warehouseId) === Number(warehouseId),
  );
  const quantity = Number(amount);

  if (!target) return false;
  if (Number(target.stock) < quantity) return false;

  target.stock = Number(target.stock) - quantity;
  product.warehouseStocks = stocks;
  product.stock = sumStocks(stocks);
  return true;
}

/**
 * Moves `amount` of a product from one linked warehouse to another.
 * Both associations must already exist on the product. The accumulated
 * `product.stock` column stays unchanged since this is an internal transfer.
 * Returns `false` when either warehouse is not linked or the source does not
 * hold enough stock.
 */
export function transferProductStock(
  product: Product,
  fromWarehouseId: number,
  toWarehouseId: number,
  amount: number,
): boolean {
  const stocks = sortedStocks(product);
  const source = stocks.find(
    (item) => Number(item.warehouseId) === Number(fromWarehouseId),
  );
  const destination = stocks.find(
    (item) => Number(item.warehouseId) === Number(toWarehouseId),
  );
  const quantity = Number(amount);

  if (!source || !destination) return false;
  if (Number(source.stock) < quantity) return false;

  source.stock = Number(source.stock) - quantity;
  destination.stock = Number(destination.stock) + quantity;
  product.warehouseStocks = stocks;
  product.stock = sumStocks(stocks);
  return true;
}
