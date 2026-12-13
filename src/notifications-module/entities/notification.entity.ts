import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToMany,
} from 'typeorm';
import { NotificationType } from '../enums/notification-type.enum';
import { NotificationSeen } from './notification-seen.entity';

@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn()
  id: number;

  @CreateDateColumn()
  date: Date;

  @Column({ type: 'varchar', length: 500 })
  message: string;

  @Column({ type: 'enum', enum: NotificationType })
  type: NotificationType;

  /** Every account that has already seen this notification. */
  @OneToMany(() => NotificationSeen, (seen) => seen.notification)
  seenBy: NotificationSeen[];
}
