import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToMany,
  JoinTable,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Account } from '../../accounts-module/entities/account.entity';
import { LocationType } from '../../common/enums/location-type.enum';

export enum ConstructionSiteStatus {
  NOT_STARTED = 'not_started',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
}

@Entity('construction_sites')
export class ConstructionSite {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 255 })
  address: string;

  @Column({
    name: 'location_type',
    type: 'enum',
    enum: LocationType,
    default: LocationType.MANUAL,
  })
  locationType: LocationType;

  @Column({ type: 'double', nullable: true })
  lat: number | null;

  @Column({ type: 'double', nullable: true })
  long: number | null;

  @Column({
    type: 'enum',
    enum: ConstructionSiteStatus,
    default: ConstructionSiteStatus.NOT_STARTED,
  })
  status: ConstructionSiteStatus;

  @ManyToMany(() => Account)
  @JoinTable({
    name: 'construction_site_managers',
    joinColumn: { name: 'constructionSiteId', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'managerId', referencedColumnName: 'id' },
  })
  managers: Account[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
