import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ExportItem } from './export-item.entity';
import { Warehouse } from '../../configuration-module/entities/warehouse.entity';

/**
 * Per-warehouse quantity exited for a single export item.
 * Used for construction-site and external exports where the user chooses
 * exactly how much stock is taken from each warehouse linked to the product.
 */
@Entity('export_item_warehouses')
export class ExportItemWarehouse {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  exitedStock: number;

  @ManyToOne(() => ExportItem, (item) => item.warehouseStocks, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'exportItemId' })
  exportItem: ExportItem;

  @Column({ name: 'warehouseId', type: 'int', nullable: true })
  warehouseId: number | null;

  @ManyToOne(() => Warehouse, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'warehouseId' })
  warehouse: Warehouse | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
