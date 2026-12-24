import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './entities/notification.entity';
import { NotificationSeen } from './entities/notification-seen.entity';
import { UserNotification } from './entities/user-notification.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationDistributionService } from './notification-distribution.service';
import { NotificationQueueService } from './notification-queue.service';
import { NotificationWorkerService } from './notification-worker.service';
import { WebsocketModule } from 'src/common/websocket/websocket.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Notification,
      NotificationSeen,
      UserNotification,
      Account,
    ]),
    WebsocketModule,
  ],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationDistributionService,
    NotificationQueueService,
    NotificationWorkerService,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
