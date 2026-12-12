import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventService } from './events.service';
import { EventController } from './events.controller';
import { EventReminderService } from './event-reminder.service';
import { CustomEvent } from './entity/event.entity';
import { NotificationsModule } from '../notifications-module/notifications.module';

@Module({
  imports: [TypeOrmModule.forFeature([CustomEvent]), NotificationsModule],
  controllers: [EventController],
  providers: [EventService, EventReminderService],
  exports: [],
})
export class EventsModule {}
