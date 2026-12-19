import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Product } from './product.entity';
import { Warehouse } from '../../configuration-module/entities/warehouse.entity';

/**
 * Join entity between a product and a warehouse.
 *
 * A product can be stored in many warehouses, and each association carries
 * its own stock for that product. The `products.stock` column is the sum of
 * every association's stock.
 */
@Entity('product_warehouses')
export class ProductWarehouse {
  @PrimaryColumn({ name: 'productId', type: 'int' })
  productId: number;

  @PrimaryColumn({ name: 'warehouseId', type: 'int' })
  warehouseId: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  stock: number;

  @ManyToOne(() => Product, (product) => product.warehouseStocks, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'productId' })
  product: Product;

  @ManyToOne(() => Warehouse, (warehouse) => warehouse.productWarehouses, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'warehouseId' })
  warehouse: Warehouse;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
