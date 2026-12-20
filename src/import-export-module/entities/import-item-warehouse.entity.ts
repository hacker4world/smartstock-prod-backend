import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ImportItem } from './import-item.entity';
import { Warehouse } from '../../configuration-module/entities/warehouse.entity';

/**
 * Per-warehouse quantity entered for a single import item.
 * An import item represents one product; its entered stock is split across
 * the product's linked warehouses through these rows.
 */
@Entity('import_item_warehouses')
export class ImportItemWarehouse {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  enteredStock: number;

  @ManyToOne(() => ImportItem, (item) => item.warehouseStocks, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'importItemId' })
  importItem: ImportItem;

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
