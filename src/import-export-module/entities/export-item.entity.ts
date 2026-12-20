// src/import-export-module/entities/export-item.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Export } from './export.entity';
import { Product } from '../../product-module/entities/product.entity';
import { ExportItemWarehouse } from './export-item-warehouse.entity';

@Entity('export_items')
export class ExportItem {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  exitedStock: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  unitPrice: number;

  @ManyToOne(() => Export, (exportEntity) => exportEntity.exportItems, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'exportId' })
  export: Export;

  @ManyToOne(() => Product, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'productId' })
  product: Product;

  /** Per-warehouse breakdown for construction-site / external exports. */
  @OneToMany(
    () => ExportItemWarehouse,
    (warehouseStock) => warehouseStock.exportItem,
    {
      cascade: true,
      eager: true,
    },
  )
  warehouseStocks: ExportItemWarehouse[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
