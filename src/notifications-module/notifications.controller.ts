import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  ParseIntPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  NotificationsService,
  NotificationWithSeen,
} from './notifications.service';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { MarkSeenDto } from './dto/mark-seen.dto';
import { ListNotificationDto } from './dto/list-notification.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Notification } from './entities/notification.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { PermissionName } from '../roles-module/permission.enum';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post()
  create(
    @Body() createNotificationDto: CreateNotificationDto,
  ): Promise<SuccessResponse<Notification>> {
    return this.notificationsService.create(createNotificationDto);
  }

  /**
   * Notifications the current account has not seen yet. Called after login so
   * badges also include events that happened while the user was away.
   * Requires the VIEW_NOTIFICATION permission.
   */
  @Get('unseen')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_NOTIFICATION)
  findUnseen(
    @Req() req: Request,
  ): Promise<SuccessResponse<{ items: NotificationWithSeen[] }>> {
    const account = req['user'] as Account;
    return this.notificationsService.findUnseenForUser(
      account.id,
      account.createdAt,
    );
  }

  @Post('list')
  findFiltered(
    @Body() listNotificationDto: ListNotificationDto,
    @Req() req: Request,
  ): Promise<SuccessResponse<{ items: NotificationWithSeen[] }>> {
    const account = req['user'] as Account;
    return this.notificationsService.findFiltered(
      listNotificationDto,
      account.id,
    );
  }

  /** Declared before `:id/seen` so the static route wins. */
  @Patch('seen-all')
  markAllAsSeen(
    @Body() markSeenDto: MarkSeenDto,
    @Req() req: Request,
  ): Promise<SuccessResponse<null>> {
    const account = req['user'] as Account;
    return this.notificationsService.markAllAsSeen(account.id, markSeenDto);
  }

  @Patch(':id/seen')
  markOneAsSeen(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<SuccessResponse<NotificationWithSeen>> {
    const account = req['user'] as Account;
    return this.notificationsService.markOneAsSeen(id, account.id);
  }
}
