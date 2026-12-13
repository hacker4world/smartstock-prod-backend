import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, In } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { NotificationSeen } from './entities/notification-seen.entity';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { MarkSeenDto } from './dto/mark-seen.dto';
import { ListNotificationDto } from './dto/list-notification.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { WebsocketService } from 'src/common/websocket/websocket.service';
import { NotificationType } from './enums/notification-type.enum';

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

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(NotificationSeen)
    private readonly notificationSeenRepository: Repository<NotificationSeen>,
    private readonly configService: ConfigService,
    private readonly websocketService: WebsocketService,
  ) {}

  async create(
    createNotificationDto: CreateNotificationDto,
  ): Promise<SuccessResponse<Notification>> {
    const notification = this.notificationRepository.create(
      createNotificationDto,
    );
    const savedNotification =
      await this.notificationRepository.save(notification);

    this.websocketService.broadcast('notification', savedNotification);
    return successResponse(savedNotification, 'Notification créée avec succès');
  }

  /**
   * Persists a stock alert notification and broadcasts a dedicated
   * `stock-alert` WebSocket event so the frontend can show a toast with
   * the product details. The realtime alert is sent even if persisting the
   * notification fails.
   */
  async createStockAlert(payload: StockAlertPayload): Promise<void> {
    const outOfStock = Number(payload.stock) <= 0;
    const message = outOfStock
      ? `Alerte stock épuisé : "${payload.productName}" est en rupture de stock (0 unité restante)`
      : `Alerte stock : "${payload.productName}" a atteint ${payload.stock} unités (seuil minimum : ${payload.minimumStock})`;

    let notificationId: number | undefined;

    try {
      const notification = await this.create({
        message,
        type: NotificationType.STOCK_ALERT,
      });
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
  async createEventReminder(payload: EventReminderPayload): Promise<void> {
    await this.create({
      message: payload.message,
      type: NotificationType.EVENT_REMINDER,
    });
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
      .where('seen.notificationId IS NULL');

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
    if (!notification) {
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
      where,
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
