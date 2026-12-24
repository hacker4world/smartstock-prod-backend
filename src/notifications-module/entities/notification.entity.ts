import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToMany,
} from 'typeorm';
import { NotificationType } from '../enums/notification-type.enum';
import { NotificationSeen } from './notification-seen.entity';
import { UserNotification } from './user-notification.entity';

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

  /**
   * Account whose action triggered this notification. It is excluded from
   * distribution so the actor never receives their own action's notification.
   * Null for system notifications (e.g. scheduled event reminders).
   */
  @Column({ type: 'int', nullable: true })
  actorAccountId: number | null;

  /** Every account that has already seen this notification (legacy). */
  @OneToMany(() => NotificationSeen, (seen) => seen.notification)
  seenBy: NotificationSeen[];

  /** Per-account inbox entries created for users with RECEIVE_NOTIFICATIONS. */
  @OneToMany(
    () => UserNotification,
    (userNotification) => userNotification.notification,
  )
  userNotifications: UserNotification[];
}
