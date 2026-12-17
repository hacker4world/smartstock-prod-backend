import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { RequestItem } from './request-items.entity';
import { ConstructionSite } from '../../construction-site-module/entities/construction-site.entity';
import { Account } from '../../accounts-module/entities/account.entity';

@Entity('product_request')
export class ProductRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date' })
  date: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  observation: string;

  @Column({ type: 'boolean', default: false })
  confirmed: boolean;

  @OneToMany(() => RequestItem, (requestItem) => requestItem.request, {
    cascade: true,
    eager: true,
  })
  requestItems: RequestItem[];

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

  @ManyToOne(() => Account, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'accountId' })
  account: Account | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  ficheExpedition: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
