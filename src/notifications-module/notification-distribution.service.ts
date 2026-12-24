import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Account } from '../accounts-module/entities/account.entity';
import { PermissionName } from '../roles-module/permission.enum';
import { Notification } from './entities/notification.entity';
import { UserNotification } from './entities/user-notification.entity';

/**
 * Fans a notification out to every account whose role currently grants the
 * RECEIVE_NOTIFICATIONS permission, except the account that triggered the
 * notification. Runs inside the BullMQ worker.
 */
@Injectable()
export class NotificationDistributionService {
  private readonly logger = new Logger(NotificationDistributionService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    @InjectRepository(UserNotification)
    private readonly userNotificationRepository: Repository<UserNotification>,
  ) {}

  async distributeNotification(notificationId: number): Promise<number> {
    const notification = await this.notificationRepository.findOne({
      where: { id: notificationId },
    });

    if (!notification) {
      this.logger.warn(
        `Notification #${notificationId} introuvable, distribution ignorée.`,
      );
      return 0;
    }

    const recipientsQuery = this.accountRepository
      .createQueryBuilder('account')
      .innerJoin('account.role', 'role')
      .innerJoin('role.permissions', 'permission')
      .where('permission.name = :permission', {
        permission: PermissionName.RECEIVE_NOTIFICATIONS,
      });

    if (notification.actorAccountId != null) {
      recipientsQuery.andWhere('account.id != :actorAccountId', {
        actorAccountId: notification.actorAccountId,
      });
    }

    const recipients = await recipientsQuery
      .select('account.id', 'id')
      .distinct(true)
      .getRawMany<{ id: number | string }>();

    if (recipients.length === 0) {
      this.logger.log(
        `Aucun utilisateur autorisé à recevoir la notification #${notificationId}.`,
      );
      return 0;
    }

    const rows = recipients.map(({ id }) => ({
      accountId: Number(id),
      notificationId: notification.id,
      isSeen: false,
    }));

    await this.userNotificationRepository
      .createQueryBuilder()
      .insert()
      .into(UserNotification)
      .values(rows)
      .orIgnore()
      .execute();

    this.logger.log(
      `Notification #${notificationId} distribuée à ${rows.length} utilisateur(s).`,
    );
    return rows.length;
  }
}
