import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToMany,
  JoinTable,
  OneToMany,
} from 'typeorm';
import { Unit } from '../../configuration-module/entities/unit.entity';
import { Category } from '../../classification-module/entities/category.entity';
import { Supplier } from '../../supplier-manufacturer-module/entities/supplier.entity';
import { Manufacturer } from '../../supplier-manufacturer-module/entities/manufacturer.entity';
import { ProductWarehouse } from './product-warehouse.entity';
import { Tva } from '../../tva-module/entities/tva.entity';

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  stock: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  minimumStock: number;

  @Column({
    name: 'average_price',
    type: 'decimal',
    precision: 12,
    scale: 2,
    default: 0,
  })
  averagePrice: number;

  @ManyToOne(() => Unit, { nullable: true, eager: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'unitId' })
  unit: Unit;

  @ManyToOne(() => Tva, (tva) => tva.products, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'tvaId' })
  tva: Tva;

  /**
   * Per-warehouse stock associations. `stock` above is the accumulated total
   * of every association's `stock`.
   */
  @OneToMany(() => ProductWarehouse, (productWarehouse) => productWarehouse.product, {
    cascade: true,
    eager: true,
  })
  warehouseStocks: ProductWarehouse[];

  @ManyToOne(() => Category, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'categoryId' })
  category: Category;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @ManyToMany(() => Supplier, (supplier) => supplier.products)
  @JoinTable({
    name: 'product_suppliers',
    joinColumn: { name: 'productId', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'supplierId', referencedColumnName: 'id' },
  })
  suppliers: Supplier[];

  @ManyToMany(() => Manufacturer, (manufacturer) => manufacturer.products)
  @JoinTable({
    name: 'product_manufacturers',
    joinColumn: { name: 'productId', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'manufacturerId', referencedColumnName: 'id' },
  })
  manufacturers: Manufacturer[];
}
