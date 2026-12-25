import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Account } from '../accounts-module/entities/account.entity';
import { PermissionName } from '../roles-module/permission.enum';
import { WebsocketService } from '../common/websocket/websocket.service';
import { Notification } from './entities/notification.entity';
import { UserNotification } from './entities/user-notification.entity';

/**
 * Fans a notification out to every account whose role currently grants the
 * RECEIVE_NOTIFICATIONS permission, except the account that triggered the
 * notification. Runs inside the BullMQ worker. After the inbox rows are
 * persisted, each recipient's open WebSocket clients receive the new inbox
 * entry in real time.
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
    private readonly websocketService: WebsocketService,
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

    const recipientIds = recipients.map(({ id }) => Number(id));

    // A retried BullMQ job must not create duplicate inbox rows nor emit the
    // same realtime notification twice.
    const existingRows = await this.userNotificationRepository.find({
      where: {
        notificationId: notification.id,
        accountId: In(recipientIds),
      },
      select: ['id', 'accountId'],
    });
    const existingAccountIds = new Set(
      existingRows.map((row) => Number(row.accountId)),
    );
    const newRecipientIds = recipientIds.filter(
      (accountId) => !existingAccountIds.has(accountId),
    );

    if (newRecipientIds.length > 0) {
      const rows = newRecipientIds.map((accountId) => ({
        accountId,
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

      // Fetch the persisted inbox rows so the realtime payload carries the
      // same UserNotification id that GET /notifications/unseen returns.
      const createdRows = await this.userNotificationRepository.find({
        where: {
          notificationId: notification.id,
          accountId: In(newRecipientIds),
        },
        select: ['id', 'accountId', 'notificationId', 'isSeen'],
      });

      for (const row of createdRows) {
        this.websocketService.emitToUser(Number(row.accountId), 'notification', {
          id: row.id,
          notificationId: notification.id,
          date: notification.date,
          message: notification.message,
          type: notification.type,
          isSeen: row.isSeen,
        });
      }
    }

    this.logger.log(
      `Notification #${notificationId} distribuée à ${recipientIds.length} utilisateur(s).`,
    );
    return recipientIds.length;
  }
}
