import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, Between } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { MarkAllReadDto } from './dto/mark-all-read.dto';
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

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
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

  async markAllAsRead(
    markAllReadDto: MarkAllReadDto,
  ): Promise<SuccessResponse<null>> {
    await this.notificationRepository.update(
      { type: markAllReadDto.type, isRead: false },
      { isRead: true },
    );
    return successResponse(
      null,
      'Toutes les notifications de ce type ont été marquées comme lues',
    );
  }

  async markOneAsRead(id: number): Promise<SuccessResponse<Notification>> {
    const notification = await this.notificationRepository.findOne({
      where: { id },
    });
    if (!notification) {
      throw new NotFoundException(`Notification avec l'ID ${id} introuvable`);
    }
    notification.isRead = true;
    const updatedNotification =
      await this.notificationRepository.save(notification);
    return successResponse(
      updatedNotification,
      'Notification marquée comme lue',
    );
  }

  async findFiltered(listNotificationDto: ListNotificationDto): Promise<
    SuccessResponse<{
      items: Notification[];
      
    }>
  > {

    const where: any = {};

    // Filter by type (exact match)
    if (listNotificationDto.type) {
      where.type = listNotificationDto.type;
    }

    // Filter by exact date (YYYY-MM-DD) — match the full day range
    

    const notifications = await this.notificationRepository.find({
      where,
      order: { date: 'DESC' },
    });

    return successResponse(
      { items: notifications },
      'Notifications récupérées avec succès',
    );
  }
}
