import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, In, IsNull, Not } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { NotificationSeen } from './entities/notification-seen.entity';
import { UserNotification } from './entities/user-notification.entity';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { MarkSeenDto } from './dto/mark-seen.dto';
import { ListNotificationDto } from './dto/list-notification.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { WebsocketService } from 'src/common/websocket/websocket.service';
import { NotificationType } from './enums/notification-type.enum';
import { NotificationQueueService, describeRedisError } from './notification-queue.service';
import { NotificationDistributionService } from './notification-distribution.service';

export interface StockAlertPayload {
  productId: number;
  productName: string;
  stock: number;
  minimumStock: number;
}

export interface EventReminderPayload {
  eventId: number;
  eventName: string;
  eventDate: string; // yyyy-MM-dd
  daysRemaining: number;
  message: string;
}

/** A notification decorated with the seen state of the requesting account. */
export interface NotificationWithSeen {
  id: number;
  date: Date;
  message: string;
  type: NotificationType;
  isSeen: boolean;
}

/** One unseen inbox entry for an account (UserNotification + Notification). */
export interface UserNotificationItem {
  id: number;
  notificationId: number;
  date: Date;
  message: string;
  type: NotificationType;
  isSeen: boolean;
}

export interface UserNotificationListResult {
  items: UserNotificationItem[];
  unseenCount: number;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(NotificationSeen)
    private readonly notificationSeenRepository: Repository<NotificationSeen>,
    private readonly configService: ConfigService,
    private readonly websocketService: WebsocketService,
    @Optional()
    @InjectRepository(UserNotification)
    private readonly userNotificationRepository?: Repository<UserNotification>,
    @Optional()
    private readonly notificationQueueService?: NotificationQueueService,
    @Optional()
    private readonly notificationDistributionService?: NotificationDistributionService,
  ) {}

  async create(
    createNotificationDto: CreateNotificationDto,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Notification>> {
    const notification = this.notificationRepository.create({
      ...createNotificationDto,
      actorAccountId: actorAccountId ?? null,
    });
    const savedNotification =
      await this.notificationRepository.save(notification);

    // Realtime delivery happens in the BullMQ distribution job once the
    // per-account inbox rows exist (see NotificationDistributionService).
    await this.scheduleDistribution(savedNotification.id);

    return successResponse(savedNotification, 'Notification créée avec succès');
  }

  /**
   * Enqueues the BullMQ fan-out job for a persisted notification. If Redis /
   * BullMQ is unavailable, distributes synchronously so the inbox is still
   * populated, and also resolves recipients again when the job runs.
   */
  private async scheduleDistribution(notificationId: number): Promise<void> {
    try {
      if (this.notificationQueueService) {
        await this.notificationQueueService.enqueueNotificationCreated(
          notificationId,
        );
        return;
      }
    } catch (error) {
      this.logger.warn(
        `Impossible d'ajouter la notification #${notificationId} à la file BullMQ (${describeRedisError(
          error,
        )}), distribution directe.`,
      );
    }

    if (!this.notificationDistributionService) return;

    try {
      await this.notificationDistributionService.distributeNotification(
        notificationId,
      );
    } catch (error) {
      this.logger.error(
        `Impossible de distribuer la notification #${notificationId} : ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Persists a stock alert notification and broadcasts a dedicated
   * `stock-alert` WebSocket event so the frontend can show a toast with
   * the product details. The realtime alert is sent even if persisting the
   * notification fails.
   */
  async createStockAlert(
    payload: StockAlertPayload,
    actorAccountId?: number | null,
  ): Promise<void> {
    const outOfStock = Number(payload.stock) <= 0;
    const message = outOfStock
      ? `Alerte stock épuisé : "${payload.productName}" est en rupture de stock (0 unité restante)`
      : `Alerte stock : "${payload.productName}" a atteint ${payload.stock} unités (seuil minimum : ${payload.minimumStock})`;

    let notificationId: number | undefined;

    try {
      const notification = await this.create(
        {
          message,
          type: NotificationType.STOCK_ALERT,
        },
        actorAccountId,
      );
      notificationId = notification.data.id;
    } catch {
      // Persisting the notification must not prevent the realtime alert.
    }

    this.websocketService.broadcast('stock-alert', {
      notificationId,
      ...payload,
      outOfStock,
      message,
    });
  }

  /**
   * Persists an upcoming-event reminder and broadcasts it through the regular
   * `notification` channel so every user sees it in the bell/feed and as a
   * toast. Reminders are global (shared inbox) on purpose.
   */
  async createEventReminder(
    payload: EventReminderPayload,
    actorAccountId?: number | null,
  ): Promise<void> {
    await this.create(
      {
        message: payload.message,
        type: NotificationType.EVENT_REMINDER,
      },
      actorAccountId,
    );
  }

  /**
   * Unseen notifications from the account's personal inbox (UserNotification
   * rows). Rows are created by the BullMQ worker for accounts whose role has
   * RECEIVE_NOTIFICATIONS at the time the event notification is processed.
   */
  async findUnseenForInbox(
    accountId: number,
  ): Promise<SuccessResponse<UserNotificationListResult>> {
    if (!this.userNotificationRepository) {
      return successResponse(
        { items: [], unseenCount: 0 },
        'Notifications non lues récupérées avec succès',
      );
    }

    const rows = await this.userNotificationRepository
      .createQueryBuilder('userNotification')
      .innerJoinAndSelect('userNotification.notification', 'notification')
      .where('userNotification.accountId = :accountId', { accountId })
      .andWhere('userNotification.isSeen = :isSeen', { isSeen: false })
      .andWhere(
        '(notification.actorAccountId IS NULL OR notification.actorAccountId != :accountId)',
        { accountId },
      )
      .orderBy('notification.date', 'DESC')
      .addOrderBy('userNotification.id', 'DESC')
      .getMany();

    const items = rows
      .filter((row) => row.notification != null)
      .map((row) => this.toInboxItem(row));

    return successResponse(
      { items, unseenCount: items.length },
      'Notifications non lues récupérées avec succès',
    );
  }

  /**
   * Every notification from the account's personal inbox, including already
   * read entries, ordered from newest to oldest.
   */
  async findAllForInbox(
    accountId: number,
  ): Promise<SuccessResponse<UserNotificationListResult>> {
    if (!this.userNotificationRepository) {
      return successResponse(
        { items: [], unseenCount: 0 },
        'Notifications récupérées avec succès',
      );
    }

    const rows = await this.userNotificationRepository
      .createQueryBuilder('userNotification')
      .innerJoinAndSelect('userNotification.notification', 'notification')
      .where('userNotification.accountId = :accountId', { accountId })
      .andWhere(
        '(notification.actorAccountId IS NULL OR notification.actorAccountId != :accountId)',
        { accountId },
      )
      .orderBy('notification.date', 'DESC')
      .addOrderBy('userNotification.id', 'DESC')
      .getMany();

    const items = rows
      .filter((row) => row.notification != null)
      .map((row) => this.toInboxItem(row));
    const unseenCount = items.filter((item) => !item.isSeen).length;

    return successResponse(
      { items, unseenCount },
      'Notifications récupérées avec succès',
    );
  }

  /** Removes every inbox entry belonging to the requesting account. */
  async clearInbox(accountId: number): Promise<SuccessResponse<null>> {
    if (this.userNotificationRepository) {
      await this.userNotificationRepository.delete({ accountId });
    }

    return successResponse(
      null,
      'Toutes les notifications ont été supprimées',
    );
  }

  async markInboxOneAsSeen(
    id: number,
    accountId: number,
  ): Promise<SuccessResponse<UserNotificationItem>> {
    if (!this.userNotificationRepository) {
      throw new NotFoundException(`Notification avec l'ID ${id} introuvable`);
    }

    const userNotification = await this.userNotificationRepository.findOne({
      where: { id, accountId },
      relations: ['notification'],
    });

    if (
      !userNotification ||
      userNotification.notification?.actorAccountId === accountId
    ) {
      throw new NotFoundException(`Notification avec l'ID ${id} introuvable`);
    }

    if (!userNotification.isSeen) {
      userNotification.isSeen = true;
      userNotification.seenAt = new Date();
      await this.userNotificationRepository.save(userNotification);
    }

    return successResponse(
      this.toInboxItem(userNotification),
      'Notification marquée comme lue',
    );
  }

  async markAllInboxAsSeen(accountId: number): Promise<SuccessResponse<null>> {
    if (this.userNotificationRepository) {
      await this.userNotificationRepository.update(
        { accountId, isSeen: false },
        { isSeen: true, seenAt: new Date() },
      );
    }

    return successResponse(
      null,
      'Toutes les notifications ont été marquées comme lues',
    );
  }

  private toInboxItem(row: UserNotification): UserNotificationItem {
    return {
      id: row.id,
      notificationId: row.notificationId,
      date: row.notification.date,
      message: row.notification.message,
      type: row.notification.type,
      isSeen: row.isSeen,
    };
  }

  /**
   * Notifications the given account has not seen yet. Used right after login
   * so badges include everything that happened while the user was away.
   * Notifications sent before the account existed are ignored so new users do
   * not get flooded with history.
   */
  async findUnseenForUser(
    accountId: number,
    accountCreatedAt?: Date | string | null,
  ): Promise<SuccessResponse<{ items: NotificationWithSeen[] }>> {
    const query = this.notificationRepository
      .createQueryBuilder('notification')
      .leftJoin(
        NotificationSeen,
        'seen',
        'seen.notificationId = notification.id AND seen.accountId = :accountId',
        { accountId },
      )
      .where('seen.notificationId IS NULL')
      .andWhere(
        '(notification.actorAccountId IS NULL OR notification.actorAccountId != :accountId)',
        { accountId },
      );

    const since = accountCreatedAt ? new Date(accountCreatedAt) : null;
    if (since && !Number.isNaN(since.getTime())) {
      query.andWhere('notification.date >= :since', { since });
    }

    const notifications = await query
      .orderBy('notification.date', 'DESC')
      .getMany();

    return successResponse(
      { items: notifications.map((n) => this.withSeen(n, false)) },
      'Notifications non lues récupérées avec succès',
    );
  }

  async markAllAsSeen(
    accountId: number,
    markSeenDto: MarkSeenDto,
  ): Promise<SuccessResponse<null>> {
    const query = this.notificationRepository
      .createQueryBuilder('notification')
      .select('notification.id', 'id')
      .leftJoin(
        NotificationSeen,
        'seen',
        'seen.notificationId = notification.id AND seen.accountId = :accountId',
        { accountId },
      )
      .where('seen.notificationId IS NULL');

    if (markSeenDto.type) {
      query.andWhere('notification.type = :type', {
        type: markSeenDto.type,
      });
    }

    const unseen = await query.getRawMany<{ id: number }>();

    if (unseen.length > 0) {
      await this.notificationSeenRepository
        .createQueryBuilder()
        .insert()
        .into(NotificationSeen)
        .values(
          unseen.map(({ id }) => ({
            notificationId: id,
            accountId,
          })),
        )
        .orIgnore()
        .execute();
    }

    return successResponse(
      null,
      markSeenDto.type
        ? 'Toutes les notifications de ce type ont été marquées comme lues'
        : 'Toutes les notifications ont été marquées comme lues',
    );
  }

  async markOneAsSeen(
    id: number,
    accountId: number,
  ): Promise<SuccessResponse<NotificationWithSeen>> {
    const notification = await this.notificationRepository.findOne({
      where: { id },
    });
    if (!notification || notification.actorAccountId === accountId) {
      throw new NotFoundException(`Notification avec l'ID ${id} introuvable`);
    }

    await this.notificationSeenRepository
      .createQueryBuilder()
      .insert()
      .into(NotificationSeen)
      .values({ notificationId: id, accountId })
      .orIgnore()
      .execute();

    return successResponse(
      this.withSeen(notification, true),
      'Notification marquée comme lue',
    );
  }

  async findFiltered(
    listNotificationDto: ListNotificationDto,
    accountId: number,
  ): Promise<SuccessResponse<{ items: NotificationWithSeen[] }>> {
    const where: any = {};

    // Filter by type (exact match)
    if (listNotificationDto.type) {
      where.type = listNotificationDto.type;
    }

    const notifications = await this.notificationRepository.find({
      where: [
        { ...where, actorAccountId: IsNull() },
        { ...where, actorAccountId: Not(accountId) },
      ],
      order: { date: 'DESC' },
    });

    const seenIds = await this.findSeenIds(
      accountId,
      notifications.map((n) => n.id),
    );

    return successResponse(
      {
        items: notifications.map((n) => this.withSeen(n, seenIds.has(n.id))),
      },
      'Notifications récupérées avec succès',
    );
  }

  /** Returns the ids of the given notifications that the account has seen. */
  private async findSeenIds(
    accountId: number,
    notificationIds: number[],
  ): Promise<Set<number>> {
    if (notificationIds.length === 0) return new Set();

    const rows = await this.notificationSeenRepository.find({
      where: {
        accountId,
        notificationId: In(notificationIds),
      },
      select: ['notificationId'],
    });

    return new Set(rows.map((row) => row.notificationId));
  }

  private withSeen(
    notification: Notification,
    isSeen: boolean,
  ): NotificationWithSeen {
    return {
      id: notification.id,
      date: notification.date,
      message: notification.message,
      type: notification.type,
      isSeen,
    };
  }
}
