import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PurchaseRequestItem } from './purchase-request-item.entity';

@Entity('purchase_requests')
export class PurchaseRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date' })
  date: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  observation: string;

  @Column({ type: 'boolean', default: false })
  confirmed: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  demandeAchat: string | null;

  @OneToMany(
    () => PurchaseRequestItem,
    (purchaseRequestItem) => purchaseRequestItem.purchaseRequest,
    {
      cascade: true,
      eager: true,
    },
  )
  purchaseRequestItems: PurchaseRequestItem[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
