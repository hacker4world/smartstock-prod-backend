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
import { Warehouse } from '../../configuration-module/entities/warehouse.entity';
import { ConstructionSite } from '../../construction-site-module/entities/construction-site.entity';
import { ExportItem } from './export-item.entity';
import { Account } from '../../accounts-module/entities/account.entity';

export enum ExportType {
  TO_WAREHOUSE = 'to-warehouse',
  TO_CONSTRUCTION_SITE = 'to-construction-site',
  EXTERNAL = 'external',
}

@Entity('exports')
export class Export {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date' })
  date: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  observation: string;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'shipping_method',
  })
  shippingMethod: string | null;

  @Column({ type: 'boolean', default: false })
  confirmed: boolean;

  @Column({ type: 'enum', enum: ExportType, name: 'export_type' })
  exportType: ExportType;

  // --- Warehouse relations (for to-warehouse) ---
  /** Source depot the stock is moved out of (interne au dépôt). */
  @ManyToOne(() => Warehouse, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'fromWarehouseId' })
  fromWarehouse: Warehouse | null;

  /** Destination depot the stock is moved into (interne au dépôt). */
  @ManyToOne(() => Warehouse, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'warehouseId' })
  warehouse: Warehouse | null;

  // --- Construction site relation (for to-construction-site) ---
  @ManyToOne(() => ConstructionSite, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'constructionSiteId' })
  constructionSite: ConstructionSite | null;

  /** Snapshot of the site name, kept after the site is deleted. */
  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'constructionSiteName',
  })
  constructionSiteName: string | null;

  // --- External export fields ---
  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'entreprise_name',
  })
  entrepriseName: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  address: string;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'matricule_fiscale',
  })
  matriculeFiscale: string;

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'client_name' })
  clientName: string;

  // --- Transporter fields ---
  @Column({ type: 'boolean', default: false, name: 'with_transporter' })
  withTransporter: boolean;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'transporter_name',
  })
  transporterName: string;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'transporter_matricule',
  })
  transporterMatricule: string;

  // --- Items ---
  @OneToMany(() => ExportItem, (exportItem) => exportItem.export, {
    cascade: true,
    eager: true,
  })
  exportItems: ExportItem[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  ficheExpedition: string;

  @ManyToOne(() => Account, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'accountId' })
  account: Account | null;
}
