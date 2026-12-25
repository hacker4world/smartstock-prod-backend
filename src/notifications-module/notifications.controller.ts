import {
  Controller,
  Delete,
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
  UserNotificationItem,
  UserNotificationListResult,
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

/**
 * Every notification route — viewing, creating, distribution inbox access and
 * seen mutations — depends on the single RECEIVE_NOTIFICATIONS permission.
 */
@Controller('notifications')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(PermissionName.RECEIVE_NOTIFICATIONS)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post()
  create(
    @Body() createNotificationDto: CreateNotificationDto,
    @Req() req: Request,
  ): Promise<SuccessResponse<Notification>> {
    const actorAccountId = (req['user'] as Account | undefined)?.id;
    return this.notificationsService.create(
      createNotificationDto,
      actorAccountId,
    );
  }

  /**
   * Unseen notifications from the current account's personal inbox. Requires
   * RECEIVE_NOTIFICATIONS, the same permission that creates the inbox rows.
   */
  @Get('unseen')
  findUnseen(
    @Req() req: Request,
  ): Promise<SuccessResponse<UserNotificationListResult>> {
    const account = req['user'] as Account;
    return this.notificationsService.findUnseenForInbox(account.id);
  }

  /** Every inbox entry for the current account, including already seen ones. */
  @Get('inbox')
  findAllInbox(
    @Req() req: Request,
  ): Promise<SuccessResponse<UserNotificationListResult>> {
    const account = req['user'] as Account;
    return this.notificationsService.findAllForInbox(account.id);
  }

  /** Clears all inbox entries belonging to the current account. */
  @Delete('inbox')
  clearInbox(@Req() req: Request): Promise<SuccessResponse<null>> {
    const account = req['user'] as Account;
    return this.notificationsService.clearInbox(account.id);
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

  @Patch('inbox/seen-all')
  markInboxAllAsSeen(@Req() req: Request): Promise<SuccessResponse<null>> {
    const account = req['user'] as Account;
    return this.notificationsService.markAllInboxAsSeen(account.id);
  }

  @Patch('inbox/:id/seen')
  markInboxOneAsSeen(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<SuccessResponse<UserNotificationItem>> {
    const account = req['user'] as Account;
    return this.notificationsService.markInboxOneAsSeen(id, account.id);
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
