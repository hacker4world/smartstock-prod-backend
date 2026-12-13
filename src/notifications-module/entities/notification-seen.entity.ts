import {
  Entity,
  PrimaryColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Notification } from './notification.entity';
import { Account } from '../../accounts-module/entities/account.entity';

/**
 * One row per (notification, account) pair: presence of the row means the
 * account has seen that notification. This makes the "seen" state per-user
 * instead of the old global `isRead` flag.
 */
@Entity('notification_seen')
export class NotificationSeen {
  @PrimaryColumn()
  notificationId: number;

  @PrimaryColumn()
  accountId: number;

  @CreateDateColumn()
  seenAt: Date;

  @ManyToOne(() => Notification, (notification) => notification.seenBy, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'notificationId' })
  notification: Notification;

  @ManyToOne(() => Account, { onDelete: 'CASCADE', eager: false })
  @JoinColumn({ name: 'accountId' })
  account: Account;
}
