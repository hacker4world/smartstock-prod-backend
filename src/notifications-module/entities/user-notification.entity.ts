import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { Notification } from './notification.entity';
import { Account } from '../../accounts-module/entities/account.entity';

/**
 * One inbox entry for an account. A row is created for every account whose
 * role grants RECEIVE_NOTIFICATIONS when a notification is dispatched.
 */
@Entity('user_notifications')
@Unique('UQ_user_notifications_account_notification', [
  'accountId',
  'notificationId',
])
@Index('IDX_user_notifications_account_seen', ['accountId', 'isSeen'])
export class UserNotification {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  accountId: number;

  @Column()
  notificationId: number;

  @Column({ type: 'boolean', default: false })
  isSeen: boolean;

  @Column({ type: 'datetime', nullable: true })
  seenAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => Account, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'accountId' })
  account: Account;

  @ManyToOne(() => Notification, (notification) => notification.userNotifications, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'notificationId' })
  notification: Notification;
}
